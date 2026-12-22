import { assertSafeRemoteEndpointUrl } from '../../../../shared/security/mediaUrl';
import type { DteEmitAdapterResult, DteEmitRequest, DteProviderAdapter } from '../dte.types';
import { buildNormalizedSiiDocument, decodeArtifactToBuffer } from '../dteUtils';

const DEFAULT_LIBREDTE_API_URL = 'https://libredte.cl/api';

export class LibreDteAdapter implements DteProviderAdapter {
  public readonly provider = 'libredte' as const;

  public async emitDocument(request: DteEmitRequest): Promise<DteEmitAdapterResult> {
    const isProd = request.mode === 'PRODUCTION';
    const environment: 'sandbox' | 'production' = isProd ? 'production' : 'sandbox';
    const apiKey = (request.credentials.apiKey || '').trim();

    if (!apiKey) {
      throw new Error('La integración DTE_SII (LibreDTE) requiere apiKey configurada.');
    }

    const rawBaseUrl = request.credentials.apiBaseUrl || DEFAULT_LIBREDTE_API_URL;
    const endpointBase = assertSafeRemoteEndpointUrl(rawBaseUrl, 'DTE_SII.apiBaseUrl')
      .toString()
      .replace(/\/+$/, '');

    const dteDocument = buildNormalizedSiiDocument(request.order, request.emisor);
    const payload = {
      certificacion: !isProd,
      dte: dteDocument
    };

    const basicToken = Buffer.from(`${apiKey}:X`, 'utf8').toString('base64');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${endpointBase}/dte/documentos/emitir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${basicToken}`,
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
        throw new Error(`LibreDTE (${environment}): ${apiMsg}`);
      }

      const tokenRaw = data.track_id ?? data.trackId ?? data.token;
      return {
        folio,
        token: tokenRaw ? String(tokenRaw) : null,
        environment,
        pdfBuffer: decodeArtifactToBuffer(data.pdf_base64 ?? data.pdf ?? data.PDF, 'pdf'),
        xmlBuffer: decodeArtifactToBuffer(data.xml_base64 ?? data.xml ?? data.XML, 'xml')
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
