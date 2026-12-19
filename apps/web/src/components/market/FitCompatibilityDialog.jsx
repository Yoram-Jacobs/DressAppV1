import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AlertTriangle, CheckCircle2, Info, Ruler, Sparkles, User, Tag } from 'lucide-react';

export default function FitCompatibilityDialog({
  open,
  onOpenChange,
  onProceed,
  fitCheck,
}) {
  const { t } = useTranslation();

  if (!fitCheck) return null;

  const isMatch = fitCheck.fitStatus === 'match' && !fitCheck.hasMismatch;
  const isClose = fitCheck.isCloseFit && !fitCheck.hasMismatch;

  const headerTone = isMatch
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-amber-600 dark:text-amber-400';
  const iconBg = isMatch
    ? 'bg-emerald-100 dark:bg-emerald-950/50'
    : 'bg-amber-100 dark:bg-amber-950/50';
  const HeaderIcon = isMatch ? CheckCircle2 : isClose ? Info : AlertTriangle;

  const dimStatusClasses = (status) => {
    if (status === 'match') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800';
    }
    if (status === 'close') {
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800';
    }
    return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800';
  };

  const hasMissingBuyerFields =
    Array.isArray(fitCheck.missingBuyerFields) && fitCheck.missingBuyerFields.length > 0;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        className="max-w-md rounded-[20px] bg-white border border-border p-6 shadow-xl"
        data-testid="fit-compatibility-dialog"
      >
        <AlertDialogHeader className="space-y-2">
          <div className={`flex items-center gap-2 ${headerTone}`}>
            <div className={`h-9 w-9 rounded-full ${iconBg} flex items-center justify-center shrink-0`}>
              <HeaderIcon className="h-5 w-5" />
            </div>
            <div>
              <AlertDialogTitle className="text-base font-bold text-dark-brand leading-tight flex items-center gap-2">
                <span>
                  {fitCheck.title ||
                    t('market.fitCheck.dialogTitle', {
                      defaultValue: 'Fit & Size Compatibility Notice',
                    })}
                </span>
                {fitCheck.isMeasurementMatch && typeof fitCheck.fitScore === 'number' && (
                  <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-secondary/40 text-dark-brand">
                    {fitCheck.fitScore}%
                  </span>
                )}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-text-brand mt-0.5">
                {fitCheck.isMeasurementMatch
                  ? t('market.fitCheck.measurementPrivacyNote', {
                      defaultValue:
                        "Compared using body measurements (not regional CN/EU/US tags). Exact seller numbers stay private.",
                    })
                  : t('market.fitCheck.dialogSubtitle', {
                      defaultValue: 'The item details differ from your saved wardrobe profile.',
                    })}
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>

        {/* Body-measurement breakdown checklist (privacy-safe: no raw seller numbers) */}
        {fitCheck.isMeasurementMatch && fitCheck.dimensions?.length > 0 && (
          <div className="mt-4 space-y-2" data-testid="fit-dimension-breakdown">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-text-brand">
              <Ruler className="h-3.5 w-3.5 text-primary-brand" />
              <span>
                {t('market.fitCheck.measurementBreakdown', {
                  defaultValue: 'Body Measurement Comparison',
                })}
              </span>
            </div>
            <div className="space-y-1.5">
              {fitCheck.dimensions.map((dim) => (
                <div
                  key={dim.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] border border-border bg-secondary/10 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-dark-brand">
                    <span>{dim.label}</span>
                    {dim.role === 'primary' && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-primary-shadow text-primary-brand">
                        {t('market.fitCheck.keyFit', { defaultValue: 'Key' })}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${dimStatusClasses(dim.status)}`}
                  >
                    {dim.deltaLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Side-by-side label/gender comparison */}
        <div className="grid grid-cols-2 gap-2 mt-4 text-xs">
          <div className="p-3 rounded-[12px] bg-secondary/15 border border-border">
            <span className="text-[11px] font-bold text-text-brand block mb-1 uppercase tracking-wider">
              {t('market.fitCheck.itemListing', { defaultValue: 'Marketplace Item' })}
            </span>
            <div className="space-y-1 font-semibold text-dark-brand">
              <div className="flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-primary-brand shrink-0" />
                <span>
                  {t('addItem.size', { defaultValue: 'Size' })}:{' '}
                  <strong className="font-extrabold">{fitCheck.listingSize}</strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-primary-brand shrink-0" />
                <span>
                  {t('addItem.gender', { defaultValue: 'Gender' })}: {fitCheck.listingGenderText}
                </span>
              </div>
            </div>
          </div>

          <div className="p-3 rounded-[12px] bg-primary-shadow/60 border border-primary-brand/30">
            <span className="text-[11px] font-bold text-primary-brand block mb-1 uppercase tracking-wider">
              {t('market.fitCheck.yourProfile', { defaultValue: 'Your Profile' })}
            </span>
            <div className="space-y-1 font-semibold text-dark-brand">
              <div className="flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-primary-brand shrink-0" />
                <span>
                  {t('addItem.size', { defaultValue: 'Size' })}:{' '}
                  <strong className="font-extrabold">{fitCheck.userSize}</strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-primary-brand shrink-0" />
                <span>
                  {t('addItem.gender', { defaultValue: 'Gender' })}: {fitCheck.userGenderText}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Detailed Reasoning points */}
        <div className="mt-4 space-y-2 max-h-48 overflow-y-auto">
          {fitCheck.reasoningPoints?.map((pt, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-[12px] border text-xs ${
                isMatch
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5 mb-1">
                {isMatch ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                )}
                <span>{pt.title}</span>
              </div>
              <p className="leading-relaxed text-[11.5px] opacity-90">{pt.text}</p>
            </div>
          ))}
          {(!fitCheck.reasoningPoints || fitCheck.reasoningPoints.length === 0) &&
            fitCheck.reasoning && (
              <div className="p-3 rounded-[12px] bg-amber-500/10 border border-amber-500/25 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
                {fitCheck.reasoning}
              </div>
            )}
          {!fitCheck.isMeasurementMatch && hasMissingBuyerFields && (
            <div className="p-3 rounded-[12px] bg-secondary/20 border border-border text-xs flex items-center justify-between gap-2">
              <span className="text-text-brand text-[11.5px]">
                {t('market.fitCheck.addMeasurementsPrompt', {
                  defaultValue: 'Add your body measurements in Profile for accurate cross-brand matching.',
                })}
              </span>
              <Link
                to="/profile"
                onClick={() => onOpenChange(false)}
                className="text-[11px] font-bold text-primary-brand underline whitespace-nowrap"
              >
                {t('market.fitCheck.updateProfile', { defaultValue: 'Update Profile' })}
              </Link>
            </div>
          )}
        </div>

        <AlertDialogFooter className="mt-5 flex gap-2 sm:justify-end">
          <AlertDialogCancel
            onClick={() => onOpenChange(false)}
            className="rounded-[10px] text-xs font-semibold"
          >
            {isMatch
              ? t('common.close', { defaultValue: 'Close' })
              : t('common.cancel', { defaultValue: 'Cancel' })}
          </AlertDialogCancel>
          {onProceed && (
            <AlertDialogAction
              onClick={() => {
                onOpenChange(false);
                onProceed();
              }}
              className="bg-primary-brand hover:bg-primary-brand/90 text-white rounded-[10px] text-xs font-bold gap-1.5"
              data-testid="proceed-fit-sandbox-btn"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {isMatch
                  ? t('market.styleSandboxBtn', { defaultValue: 'Style with my Wardrobe' })
                  : t('market.fitCheck.proceedAnyway', { defaultValue: 'Style Anyway' })}
              </span>
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
