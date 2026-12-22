import type { BranchDto } from '@/types/api';

export interface AddressSuggestion {
  id: string;
  label: string;
  secondaryText?: string;
  source: 'google' | 'nominatim';
  placePrediction?: GooglePlacePredictionLike;
  lat?: number;
  lng?: number;
  commune?: string;
}

export interface ResolvedAddressResult {
  streetAndNumber: string;
  commune: string;
  lat: number | null;
  lng: number | null;
  formattedAddress: string;
}

export interface ReverseGeocodeResult {
  streetAndNumber: string;
  commune: string;
  formattedAddress: string;
  source: 'google' | 'nominatim' | 'fallback';
}

export interface GooglePlacePredictionLike {
  placeId?: string;
  text?: { text?: string };
  mainText?: { text?: string };
  secondaryText?: { text?: string };
  toPlace?: () => {
    fetchFields: (opts: { fields: string[] }) => Promise<{
      place?: {
        formattedAddress?: string;
        addressComponents?: Array<{
          longText?: string;
          shortText?: string;
          types?: string[];
        }>;
        location?: {
          lat: () => number;
          lng: () => number;
        };
      };
    }>;
  };
}

interface GoogleMapsGlobal {
  maps?: {
    importLibrary?: (name: string) => Promise<Record<string, unknown>>;
    Geocoder?: new () => {
      geocode: (req: {
        location: { lat: number; lng: number };
        region?: string;
        language?: string;
      }) => Promise<{ results?: GoogleGeocodeResultLike[] }>;
    };
    places?: {
      AutocompleteSessionToken?: new () => unknown;
      AutocompleteSuggestion?: {
        fetchAutocompleteSuggestions: (req: {
          input: string;
          includedRegionCodes?: string[];
          language?: string;
          sessionToken?: unknown;
        }) => Promise<{ suggestions?: Array<{ placePrediction?: GooglePlacePredictionLike }> }>;
      };
    };
  };
}

interface GoogleGeocodeResultLike {
  formatted_address?: string;
  types?: string[];
  geometry?: {
    location_type?: string;
  };
  address_components?: Array<{
    long_name?: string;
    short_name?: string;
    types?: string[];
  }>;
}

declare global {
  interface Window {
    google?: GoogleMapsGlobal;
    gm_authFailure?: () => void;
    __sushiGoogleMapsInit?: () => void;
  }
}

let activeKey: string | null = null;
let loadPromise: Promise<GoogleMapsGlobal['maps'] | null> | null = null;
let authFailed = false;

export function hasGoogleMapsAuthFailed(): boolean {
  return authFailed;
}

export function loadGoogleMapsApi(
  publicKey: string | null | undefined
): Promise<GoogleMapsGlobal['maps'] | null> {
  if (typeof window === 'undefined' || !publicKey || !publicKey.trim() || authFailed) {
    return Promise.resolve(null);
  }

  const trimmedKey = publicKey.trim();
  if (window.google?.maps && activeKey === trimmedKey) {
    return Promise.resolve(window.google.maps);
  }

  if (loadPromise && activeKey === trimmedKey) {
    return loadPromise;
  }

  activeKey = trimmedKey;
  loadPromise = new Promise((resolve) => {
    window.gm_authFailure = () => {
      authFailed = true;
      window.dispatchEvent(new CustomEvent('sushi1010:google-maps-auth-failure'));
      resolve(null);
    };

    const existingScript = document.getElementById('google-maps-js-sdk');
    if (existingScript && window.google?.maps) {
      resolve(window.google.maps);
      return;
    }

    const timer = window.setTimeout(() => {
      resolve(window.google?.maps ?? null);
    }, 8000);

    window.__sushiGoogleMapsInit = () => {
      window.clearTimeout(timer);
      resolve(window.google?.maps ?? null);
    };

    const script = document.createElement('script');
    script.id = 'google-maps-js-sdk';
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      trimmedKey
    )}&libraries=places,marker&language=es&region=CL&loading=async&callback=__sushiGoogleMapsInit`;
    script.onerror = () => {
      window.clearTimeout(timer);
      loadPromise = null;
      resolve(null);
    };

    document.head.appendChild(script);
  });

  return loadPromise;
}

export async function searchNominatimAddresses(query: string): Promise<AddressSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) {
    return [];
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=cl&limit=5&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) {
      return [];
    }
    const items = (await res.json()) as Array<{
      place_id?: number | string;
      display_name?: string;
      lat?: string;
      lon?: string;
      address?: {
        road?: string;
        house_number?: string;
        city?: string;
        town?: string;
        suburb?: string;
        municipality?: string;
      };
    }>;

    return items.map((item, index) => {
      const road = item.address?.road || '';
      const number = item.address?.house_number || '';
      const streetLine = [road, number].filter(Boolean).join(' ').trim();
      const commune =
        item.address?.city || item.address?.town || item.address?.municipality || item.address?.suburb || '';
      const label = streetLine || item.display_name || trimmed;

      return {
        id: String(item.place_id ?? `nom-${index}`),
        label,
        secondaryText: commune || item.display_name,
        source: 'nominatim' as const,
        lat: item.lat ? Number.parseFloat(item.lat) : undefined,
        lng: item.lon ? Number.parseFloat(item.lon) : undefined,
        commune
      };
    });
  } catch {
    return [];
  }
}

export async function fetchAddressSuggestions(
  query: string,
  sessionToken?: unknown
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) {
    return [];
  }

  if (typeof window !== 'undefined' && !authFailed && window.google?.maps) {
    try {
      const maps = window.google.maps;
      let placesLib = maps.places;
      if (!placesLib?.AutocompleteSuggestion && maps.importLibrary) {
        placesLib = (await maps.importLibrary('places')) as typeof placesLib;
      }

      if (placesLib?.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
        const result = await Promise.race([
          placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: trimmed,
            includedRegionCodes: ['cl'],
            language: 'es',
            sessionToken
          }),
          new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), 2500);
          })
        ]);

        const suggestions = result?.suggestions || [];
        if (suggestions.length > 0) {
          return suggestions
            .map((entry, idx): AddressSuggestion | null => {
              const pred = entry.placePrediction;
              if (!pred) return null;
              const mainText = pred.mainText?.text || pred.text?.text || '';
              if (!mainText) return null;
              return {
                id: pred.placeId || `gplace-${idx}`,
                label: mainText,
                secondaryText: pred.secondaryText?.text || '',
                source: 'google',
                placePrediction: pred
              };
            })
            .filter((item): item is AddressSuggestion => item !== null);
        }
      }
    } catch {
      // Fallback to Nominatim below
    }
  }

  return searchNominatimAddresses(trimmed);
}

export async function resolveGooglePlaceDetails(
  prediction: GooglePlacePredictionLike
): Promise<ResolvedAddressResult | null> {
  if (!prediction.toPlace) {
    return null;
  }

  try {
    const placeResult = await prediction.toPlace().fetchFields({
      fields: ['formattedAddress', 'addressComponents', 'location']
    });
    const place = placeResult.place;
    if (!place) {
      return null;
    }

    let route = '';
    let streetNumber = '';
    let commune = '';

    for (const comp of place.addressComponents || []) {
      const types = comp.types || [];
      if (types.includes('route')) {
        route = comp.longText || comp.shortText || '';
      } else if (types.includes('street_number')) {
        streetNumber = comp.longText || comp.shortText || '';
      } else if (
        types.includes('locality') ||
        types.includes('administrative_area_level_3') ||
        types.includes('sublocality')
      ) {
        if (!commune) {
          commune = comp.longText || comp.shortText || '';
        }
      }
    }

    const streetAndNumber =
      [route, streetNumber].filter(Boolean).join(' ').trim() ||
      place.formattedAddress?.split(',')[0]?.trim() ||
      '';

    return {
      streetAndNumber,
      commune,
      lat: place.location ? place.location.lat() : null,
      lng: place.location ? place.location.lng() : null,
      formattedAddress: place.formattedAddress || streetAndNumber
    };
  } catch {
    return null;
  }
}

export function extractBestGoogleGeocodeAddress(results: GoogleGeocodeResultLike[]): {
  streetAndNumber: string;
  commune: string;
  formattedAddress: string;
} | null {
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  let bestScore = -1;
  let bestOutput: { streetAndNumber: string; commune: string; formattedAddress: string } | null = null;

  for (const res of results) {
    let route = '';
    let streetNumber = '';
    let commune = '';

    for (const comp of res.address_components || []) {
      const types = comp.types || [];
      if (types.includes('route')) {
        route = comp.long_name || comp.short_name || '';
      } else if (types.includes('street_number')) {
        streetNumber = comp.long_name || comp.short_name || '';
      } else if (types.includes('locality') || types.includes('administrative_area_level_3')) {
        if (!commune) {
          commune = comp.long_name || comp.short_name || '';
        }
      }
    }

    let score = 0;
    if (route && streetNumber) score += 1000;
    else if (route) score += 400;
    if (res.types?.includes('street_address')) score += 120;
    if (res.geometry?.location_type === 'ROOFTOP') score += 90;

    if (score > bestScore) {
      bestScore = score;
      const streetAndNumber =
        [route, streetNumber].filter(Boolean).join(' ').trim() ||
        res.formatted_address?.split(',')[0]?.trim() ||
        '';
      bestOutput = {
        streetAndNumber,
        commune,
        formattedAddress: res.formatted_address || streetAndNumber
      };
    }
  }

  return bestOutput;
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  publicKey?: string | null
): Promise<ReverseGeocodeResult> {
  if (typeof window !== 'undefined' && !authFailed && (window.google?.maps || publicKey)) {
    try {
      const maps = window.google?.maps || (await loadGoogleMapsApi(publicKey));
      if (maps?.Geocoder) {
        const geocoder = new maps.Geocoder();
        const response = await geocoder.geocode({
          location: { lat, lng },
          region: 'CL',
          language: 'es'
        });
        const best = extractBestGoogleGeocodeAddress(response.results || []);
        if (best && best.streetAndNumber) {
          return {
            ...best,
            source: 'google'
          };
        }
      }
    } catch {
      // Fallback to Nominatim below
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lng))}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500)
    });
    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string;
        address?: {
          road?: string;
          house_number?: string;
          city?: string;
          town?: string;
          municipality?: string;
          suburb?: string;
        };
      };
      const road = data.address?.road || '';
      const number = data.address?.house_number || '';
      const streetAndNumber =
        [road, number].filter(Boolean).join(' ').trim() ||
        data.display_name?.split(',')[0]?.trim() ||
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      const commune =
        data.address?.city || data.address?.town || data.address?.municipality || data.address?.suburb || '';
      return {
        streetAndNumber,
        commune,
        formattedAddress: data.display_name || streetAndNumber,
        source: 'nominatim'
      };
    }
  } catch {
    // Ignore reverse geocoding network error
  }

  return {
    streetAndNumber: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    commune: '',
    formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    source: 'fallback'
  };
}

export function calculateHaversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function resolveBestBranchForLocation(
  branches: BranchDto[],
  coords?: { lat?: number | null; lng?: number | null; commune?: string | null }
): BranchDto | null {
  if (!branches || branches.length === 0) {
    return null;
  }

  const openBranches = branches.filter((b) => b.isOpen);
  const pool = openBranches.length > 0 ? openBranches : branches;

  if (
    coords?.lat !== null &&
    coords?.lat !== undefined &&
    coords?.lng !== null &&
    coords?.lng !== undefined
  ) {
    const withCoords = pool.filter((b) => b.lat !== null && b.lng !== null);
    if (withCoords.length > 0) {
      let closest: BranchDto | null = null;
      let minDist = Number.POSITIVE_INFINITY;
      for (const b of withCoords) {
        const dist = calculateHaversineKm(coords.lat, coords.lng, b.lat as number, b.lng as number);
        if (dist < minDist) {
          minDist = dist;
          closest = b;
        }
      }
      if (closest) {
        return closest;
      }
    }
  }

  if (coords?.commune) {
    const needle = coords.commune.trim().toLowerCase();
    const byCommune = pool.find((b) => b.commune.trim().toLowerCase() === needle);
    if (byCommune) {
      return byCommune;
    }
  }

  return pool[0] ?? null;
}

export function parseStreetAndHouseNumber(raw: string): { street: string; houseNumber: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.*?)\s+(\d+[a-zA-Z]?)$/);
  if (match && match[1] && match[2]) {
    return { street: match[1].trim(), houseNumber: match[2].trim() };
  }
  return { street: trimmed, houseNumber: '' };
}

export function mergePinAddressPreservingManualNumber(pinStreet: string, currentInput: string): string {
  const pinParsed = parseStreetAndHouseNumber(pinStreet);
  if (pinParsed.houseNumber) {
    return pinStreet;
  }
  const currentParsed = parseStreetAndHouseNumber(currentInput);
  if (currentParsed.houseNumber && pinParsed.street) {
    return `${pinParsed.street} ${currentParsed.houseNumber}`.trim();
  }
  return pinStreet;
}

export function requestBrowserGeolocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GEOLOCATION_UNSUPPORTED'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude
        });
      },
      (err) => {
        reject(new Error(err.message || 'GEOLOCATION_DENIED'));
      },
      {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 60000
      }
    );
  });
}

export async function obtainNetworkIpCoordinates(
  publicKey: string | null | undefined
): Promise<{ lat: number; lng: number } | null> {
  if (!publicKey || !publicKey.trim()) {
    return null;
  }
  try {
    const res = await fetch(
      `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(publicKey.trim())}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ considerIp: true }),
        signal: AbortSignal.timeout(2500)
      }
    );
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { location?: { lat?: number; lng?: number } };
    if (typeof data.location?.lat === 'number' && typeof data.location?.lng === 'number') {
      return { lat: data.location.lat, lng: data.location.lng };
    }
    return null;
  } catch {
    return null;
  }
}
