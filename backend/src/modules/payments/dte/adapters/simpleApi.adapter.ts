import { assertSafeRemoteEndpointUrl } from '../../../../shared/security/mediaUrl';
import type { DteEmitAdapterResult, DteEmitRequest, DteProviderAdapter } from '../dte.types';
import { buildNormalizedSiiDocument, decodeArtifactToBuffer } from '../dteUtils';

const SANDBOX_API_URL = 'https://certificacion.simpleapi.cl';
const PRODUCTION_API_URL = 'https://api.simpleapi.cl';

export class SimpleApiDteAdapter implements DteProviderAdapter {
  public readonly provider = 'simpleapi' as const;

  public async emitDocument(request: DteEmitRequest): Promise<DteEmitAdapterResult> {
    const isProd = request.mode === 'PRODUCTION';
    const environment: 'sandbox' | 'production' = isProd ? 'production' : 'sandbox';
    const apiKey = (request.credentials.apiKey || '').trim();

    if (!apiKey) {
      throw new Error('La integración DTE_SII (SimpleAPI) requiere apiKey configurada.');
    }

    const rawBaseUrl = request.credentials.apiBaseUrl || (isProd ? PRODUCTION_API_URL : SANDBOX_API_URL);
    const endpointBase = assertSafeRemoteEndpointUrl(rawBaseUrl, 'DTE_SII.apiBaseUrl')
      .toString()
      .replace(/\/+$/, '');

    const dteDocument = buildNormalizedSiiDocument(request.order, request.emisor);
    const cafXml =
      request.order.dteType === 'FACTURA'
        ? request.credentials.cafFacturaXml
        : request.credentials.cafBoletaXml;

    const payload = {
      ambiente: isProd ? 'produccion' : 'certificacion',
      tipoDte: request.order.dteType === 'FACTURA' ? 33 : 39,
      dte: dteDocument,
      ...(cafXml ? { cafXml } : {}),
      ...(request.credentials.certificateBase64
        ? {
            certificado: {
              pfxBase64: request.credentials.certificateBase64,
              password: request.credentials.certificatePassword || ''
            }
          }
        : {})
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${endpointBase}/api/v1/dte/generar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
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

      const folio = Number(data?.folio ?? data?.FOLIO);
      if (!response.ok || !data || !Number.isFinite(folio) || folio <= 0) {
        const apiMsg =
          (typeof data?.error === 'string' ? data.error : '') ||
          (typeof data?.message === 'string' ? data.message : '') ||
          (rawText ? rawText.slice(0, 300) : `HTTP ${response.status}`);
        throw new Error(`SimpleAPI (${environment}): ${apiMsg}`);
      }

      const tokenRaw = data.trackId ?? data.token ?? data.TOKEN;
      return {
        folio,
        token: tokenRaw ? String(tokenRaw) : null,
        environment,
        pdfBuffer: decodeArtifactToBuffer(data.pdfBase64 ?? data.pdf ?? data.PDF, 'pdf'),
        xmlBuffer: decodeArtifactToBuffer(data.xmlBase64 ?? data.xml ?? data.XML, 'xml')
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
