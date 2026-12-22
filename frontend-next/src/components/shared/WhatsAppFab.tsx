'use client';

import { useI18n } from '@/components/providers/I18nProvider';
import { WhatsAppIcon } from '@/components/shared/BrandIcons';
import type { BranchDto } from '@/types/api';

export interface WhatsAppFabProps {
  branch: BranchDto | null;
  tenantName: string;
  onRequestBranchPicker: () => void;
  hidden?: boolean;
  /** Eleva el botón cuando el banner inferior de cookies está visible para que nunca quede tapado */
  elevated?: boolean;
}

function normalizeWhatsAppPhone(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return '';
  }
  if (digits.length === 9) {
    return `56${digits}`;
  }
  return digits;
}

export function WhatsAppFab({
  branch,
  tenantName,
  onRequestBranchPicker,
  hidden = false,
  elevated = false
}: WhatsAppFabProps) {
  const { t } = useI18n();

  if (hidden) {
    return null;
  }

  const normalizedPhone = normalizeWhatsAppPhone(branch?.whatsapp || branch?.phone);
  const positionClasses = elevated
    ? 'bottom-36 right-5 z-[55] sm:bottom-24'
    : 'bottom-5 right-5 z-40';

  if (branch && normalizedPhone) {
    const prefilled = encodeURIComponent(
      `Hola ${tenantName} (${branch.commune || branch.name}), quiero hacer una consulta o pedido por WhatsApp.`
    );
    const href = `https://wa.me/${normalizedPhone}?text=${prefilled}`;
    const accessibleLabel = `${t('locales.whatsappBranch')} (${branch.commune || branch.name})`;

    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={accessibleLabel}
        title={accessibleLabel}
        className={`fixed ${positionClasses} inline-flex h-[60px] w-[60px] origin-center items-center justify-center rounded-full bg-[#0E7232] text-white shadow-[var(--shadow-lg)] transition-[transform,background-color] duration-200 ease-out hover:scale-110 hover:bg-[#0B5C28] focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none motion-reduce:hover:scale-100`}
      >
        <WhatsAppIcon className="h-8 w-8 shrink-0" />
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={onRequestBranchPicker}
      aria-label={t('locales.whatsappBranch')}
      title={t('locales.whatsappBranch')}
      className={`fixed ${positionClasses} inline-flex h-[60px] w-[60px] origin-center items-center justify-center rounded-full bg-[#0E7232] text-white shadow-[var(--shadow-lg)] transition-[transform,background-color] duration-200 ease-out hover:scale-110 hover:bg-[#0B5C28] focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none motion-reduce:hover:scale-100`}
    >
      <WhatsAppIcon className="h-8 w-8 shrink-0" />
    </button>
  );
}
