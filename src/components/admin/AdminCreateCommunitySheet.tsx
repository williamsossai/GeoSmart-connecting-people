import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { adminCreateCommunityFs } from '../../lib/admin-repo.ts';
import type { Release2CommunityKind } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface AdminCreateCommunitySheetProps {
  open: boolean;
  onClose: () => void;
  onCreated: (created: { communityId: string; name: string }) => Promise<void> | void;
}

export const AdminCreateCommunitySheet: React.FC<AdminCreateCommunitySheetProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Release2CommunityKind>('village');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState('');
  const [district, setDistrict] = useState('');
  const [village, setVillage] = useState('');
  const [description, setDescription] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const resetForm = () => {
    setKind('village');
    setName('');
    setCountry('');
    setRegion('');
    setDistrict('');
    setVillage('');
    setDescription('');
    setRulesText('');
    setErrorMsg(null);
  };

  const handleClose = () => {
    if (submitting) return;
    setErrorMsg(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg(t('admin.communities.errorEnterName'));
      return;
    }
    if (!country.trim()) {
      setErrorMsg(t('admin.communities.errorEnterCountry'));
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await adminCreateCommunityFs({
        name: name.trim(),
        communityKind: kind,
        country: country.trim(),
        region: region.trim(),
        district: district.trim(),
        village: village.trim(),
        description: description.trim(),
        rulesText: rulesText.trim(),
      });
      resetForm();
      await onCreated(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('admin.communities.errorCreateFailed'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-community-sheet-title"
      className="fixed inset-0 z-50 bg-gs-bg md:bg-gs-text/45 md:backdrop-blur-xs flex md:items-center md:justify-center md:p-6"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full h-dvh md:h-auto md:max-h-[90dvh] md:max-w-lg bg-gs-bg md:rounded-2xl md:border md:border-gs-border md:shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header matching CreateCommunity.dc.html */}
        <header className="shrink-0 px-5 pt-5 pb-2 flex items-center justify-between gap-3">
          <h2
            id="create-community-sheet-title"
            className="text-2xl font-bold text-gs-text tracking-tight"
          >
            {t('admin.communities.createFull')}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label={t('common.close')}
            className="h-11 w-11 shrink-0 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-50"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        <p className="shrink-0 px-5 pb-3 text-xs text-gs-muted">
          {t('admin.communities.createSheetSubtitle')}
        </p>

        {/* Scrollable fields */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5 space-y-3">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="cc-kind"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldKind')}
            </label>
            <select
              id="cc-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as Release2CommunityKind)}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="village">{t('admin.communities.kindCommunity')}</option>
              <option value="clan">{t('admin.communities.kindClan')}</option>
              <option value="association">{t('admin.communities.kindAssociation')}</option>
              <option value="other">{t('admin.communities.kindOther')}</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="cc-name"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldName')}
            </label>
            <input
              id="cc-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('admin.communities.fieldNamePlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-country"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldCountry')}
            </label>
            <input
              id="cc-country"
              type="text"
              required
              maxLength={100}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder={t('admin.communities.fieldCountryPlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-region"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldRegion')}
            </label>
            <input
              id="cc-region"
              type="text"
              maxLength={120}
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder={t('admin.communities.fieldRegionPlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-district"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldDistrict')}
            </label>
            <input
              id="cc-district"
              type="text"
              maxLength={120}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder={t('admin.communities.fieldDistrictPlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-village"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldVillage')}
            </label>
            <input
              id="cc-village"
              type="text"
              maxLength={120}
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              placeholder={t('admin.communities.fieldVillagePlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-desc"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldDescription')}
            </label>
            <textarea
              id="cc-desc"
              rows={3}
              maxLength={1500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('admin.communities.fieldDescriptionPlaceholder')}
              className="w-full min-h-[72px] px-3 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          <div>
            <label
              htmlFor="cc-rules"
              className="block text-xs font-semibold text-gs-text mb-1"
            >
              {t('admin.communities.fieldRules')}
            </label>
            <textarea
              id="cc-rules"
              rows={3}
              maxLength={5000}
              value={rulesText}
              onChange={(e) => setRulesText(e.target.value)}
              placeholder={t('admin.communities.fieldRulesPlaceholder')}
              className="w-full min-h-[72px] px-3 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
        </div>

        {/* Sticky footer matching CreateCommunity.dc.html */}
        <div className="shrink-0 px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] border-t border-gs-border bg-gs-surface flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            className="flex-1 min-h-11 rounded-full border border-gs-border bg-gs-surface text-sm font-bold text-gs-text hover:bg-gs-bg transition disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex-[2] min-h-11 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 transition disabled:opacity-60"
          >
            {submitting
              ? t('admin.communities.creating')
              : t('admin.communities.createFull')}
          </button>
        </div>
      </form>
    </div>
  );
};
