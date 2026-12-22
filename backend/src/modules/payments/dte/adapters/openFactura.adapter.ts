import { assertSafeRemoteEndpointUrl } from '../../../../shared/security/mediaUrl';
import type { DteEmitAdapterResult, DteEmitRequest, DteProviderAdapter } from '../dte.types';
import { buildNormalizedSiiDocument, decodeArtifactToBuffer } from '../dteUtils';

const SANDBOX_API_URL = 'https://dev-api.haulmer.com';
const PRODUCTION_API_URL = 'https://api.haulmer.com';

export class OpenFacturaDteAdapter implements DteProviderAdapter {
  public readonly provider = 'openfactura' as const;

  public async emitDocument(request: DteEmitRequest): Promise<DteEmitAdapterResult> {
    const isProd = request.mode === 'PRODUCTION';
    const environment: 'sandbox' | 'production' = isProd ? 'production' : 'sandbox';
    const apiKey = (request.credentials.apiKey || '').trim();

    if (!apiKey) {
      throw new Error('La integración DTE_SII (Haulmer/OpenFactura) requiere apiKey configurada.');
    }

    const rawBaseUrl = request.credentials.apiBaseUrl || (isProd ? PRODUCTION_API_URL : SANDBOX_API_URL);
    const endpointBase = assertSafeRemoteEndpointUrl(rawBaseUrl, 'DTE_SII.apiBaseUrl').origin;

    const payload = {
      response: ['XML', 'PDF', 'TIMBRE', 'LOGO', 'FOLIO', 'RESOLUCION'],
      dte: buildNormalizedSiiDocument(request.order, request.emisor)
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${endpointBase}/v2/dte/document`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          'Idempotency-Key': request.idempotencyKey
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const rawText = await response.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        data = null;
      }

      const folio = Number(data?.FOLIO);
      if (!response.ok || !data || !Number.isFinite(folio) || folio <= 0) {
        const nestedErr = (data?.error as { message?: string } | undefined)?.message;
        const apiMsg =
          nestedErr ||
          (typeof data?.message === 'string' ? data.message : '') ||
          (typeof data?.details === 'string' ? data.details : '') ||
          (rawText ? rawText.slice(0, 300) : `HTTP ${response.status}`);
        throw new Error(`OpenFactura (${environment}): ${apiMsg}`);
      }

      return {
        folio,
        token: data.TOKEN ? String(data.TOKEN) : null,
        environment,
        pdfBuffer: decodeArtifactToBuffer(data.PDF, 'pdf'),
        xmlBuffer: decodeArtifactToBuffer(data.XML, 'xml')
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
