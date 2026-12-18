import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  Share2,
  Calendar as CalIcon,
  CloudSun,
  MapPin,
  ChevronRight,
  Shirt,
  Layers,
  Footprints,
  ShirtIcon,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import AvatarViewer from '@/components/AvatarViewer';
import DressingRoom3D from '@/components/DressingRoom3D';
import HarmonyBadge from '@/components/stylist/HarmonyBadge';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import ShareOutfitModal from '@/components/stylist/ShareOutfitModal';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { labelForRole, labelForDressCode } from '@/lib/taxonomy';
import { formatOutfitTitle, formatOutfitDescription } from '@/lib/outfitLocalization';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import {
  calculateOutfitValue,
  determineOutfitStyle,
  extractEvaluationMetrics,
  calculateOverallMatchingGrade,
} from '@/lib/outfitMetrics';

const roleIcon = (role) => {
  const key = (role || '').toLowerCase();
  if (key.includes('top') || key.includes('shirt')) return <Shirt />;
  if (key.includes('bottom') || key.includes('pant') || key.includes('jean')) return <Layers />;
  if (key.includes('shoe') || key.includes('sneaker')) return <Footprints />;
  if (key.includes('outer') || key.includes('jacket')) return <ShirtIcon />;
  return <Tag />;
};

const PieceThumbnail = ({ imgUrl, alt, role }) => {
  const [error, setError] = useState(false);
  if (!imgUrl || error) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[var(--primary-color)]">
        {roleIcon(role)}
      </div>
    );
  }
  return (
    <img
      src={imgUrl}
      alt={alt || ''}
      className="w-full h-full object-cover"
      onError={() => setError(true)}
    />
  );
};

function buildFallbackOutfitItemsMap(garments, closetItems = []) {
  const map = {};
  garments.forEach((g, idx) => {
    if (!g) return;
    const cid = g.closet_item_id || g.id;
    const ci = (closetItems || []).find((c) => c && (c.id === cid || c._id === cid));
    const roleKey = g.role || ci?.category || `item_${idx}`;
    const img = (ci ? bestImageUrl(ci) : null) || g.image_url || g.clean_image_url || '';
    map[roleKey] = {
      ...(ci || {}),
      ...g,
      id: cid,
      role: roleKey,
      image_url: img,
      clean_image_url: g.clean_image_url || ci?.clean_image_url || img,
    };
  });
  return map;
}

export default function OutfitPlannerPane({
  plannerOutfit = null,
  closetItems = [],
  user = null,
  onReplaceItem = null,
  className = '',
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [shareOpen, setShareOpen] = useState(false);
  const [dressingRoomOpen, setDressingRoomOpen] = useState(false);

  const rawGarments = useMemo(() => {
    if (Array.isArray(plannerOutfit?.garments) && plannerOutfit.garments.length > 0) {
      return plannerOutfit.garments;
    }
    if (Array.isArray(plannerOutfit?.items) && plannerOutfit.items.length > 0) {
      return plannerOutfit.items;
    }
    return [];
  }, [plannerOutfit]);

  const hasGarments = rawGarments.length > 0;

  const garmentKey = rawGarments
    .map((g) => `${g?.closet_item_id || g?.id || ''}:${g?.role || ''}`)
    .join('|');
  const outfitName = plannerOutfit?.name || '';
  const outfitDescription = plannerOutfit?.description || '';

  // Keyed on garment IDs/roles, name, and description so ShareOutfitModal does not re-mint links on unrelated re-renders
  const shareOutfitObj = useMemo(() => {
    if (!hasGarments) return null;
    return {
      id: plannerOutfit?.id || `planner-${garmentKey}`,
      name: outfitName || t('stylist.outfitPlanner', { defaultValue: 'Outfit Planner' }),
      description: outfitDescription,
      garments: rawGarments,
      items: rawGarments,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasGarments, garmentKey, outfitName, outfitDescription]);

  const resolvedOutfitItems = useMemo(() => {
    if (plannerOutfit?.outfitItems && Object.keys(plannerOutfit.outfitItems).length > 0) {
      return plannerOutfit.outfitItems;
    }
    return buildFallbackOutfitItemsMap(rawGarments, closetItems);
  }, [plannerOutfit?.outfitItems, rawGarments, closetItems]);

  const plannerEvaluation = useOutfitEvaluation(rawGarments, {
    weather: plannerOutfit?.weather || null,
    occasion: plannerOutfit?.occasion || plannerOutfit?.prompt || 'daily',
    location: plannerOutfit?.usage?.location || null,
    eventName: plannerOutfit?.usage?.event_name || null,
    closetItems,
    initialEvaluation: plannerOutfit?.aesthetic_evaluation || null,
    enabled: hasGarments,
  });

  const detailMetrics = useMemo(
    () => (hasGarments ? extractEvaluationMetrics(plannerEvaluation) : null),
    [hasGarments, plannerEvaluation]
  );

  const overallMatchingGrade = useMemo(
    () => calculateOverallMatchingGrade(detailMetrics),
    [detailMetrics]
  );

  const detailColors = useMemo(() => {
    return rawGarments
      .map((g) => {
        const cid = g?.closet_item_id || g?.id;
        const item = (closetItems || []).find((it) => it && (it.id === cid || it._id === cid));
        const name = g?.color || item?.color || (Array.isArray(item?.colors) && item.colors[0]?.name) || null;
        return name ? { name } : null;
      })
      .filter(Boolean);
  }, [rawGarments, closetItems]);

  const weatherText = useMemo(() => {
    const w = plannerOutfit?.weather;
    if (!w) return '';
    if (typeof w === 'string') return w;
    return w.summary || w.description || w.condition || '';
  }, [plannerOutfit?.weather]);

  const displayTitle = outfitName
    ? formatOutfitTitle(outfitName, t) || outfitName
    : t('stylist.outfitPlanner', { defaultValue: 'Outfit Planner' });

  const displayDescription = outfitDescription
    ? (formatOutfitDescription(outfitDescription, t, labelForDressCode) || outfitDescription)
    : (plannerOutfit?.prompt && plannerOutfit.prompt !== 'daily'
      ? labelForDressCode(String(plannerOutfit.prompt).toLowerCase(), t)
      : '');

  const displayDate = plannerOutfit?.usage?.date || new Date().toISOString().split('T')[0];

  return (
    <div
      className={cn(
        'bg-white rounded-[12px] shadow-[0_12px_36px_rgba(20,30,25,0.06)] p-5 mt-5 border border-border',
        className
      )}
      data-testid="outfit-planner-pane"
    >
      {/* Header Bar: Title on left; ONLY Share + 3D Try-On on right */}
      <div className="flex items-center justify-between pb-5 flex-wrap gap-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--primary-color)]">
          <Sparkles className="!h-3.5 !w-3.5 text-[var(--primary-color)]" />
          <span>{t('stylist.outfitPlanner', { defaultValue: 'Outfit Planner' })}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            disabled={!hasGarments}
            onClick={() => setShareOpen(true)}
            className="rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-4 py-[5px] leading-[22px] !shadow-none border border-[#666] hover:!border-[var(--primary-color)] hover:!text-[var(--primary-color)]"
            data-testid="planner-share-btn"
          >
            <Share2 className="!h-3.5 !w-3.5" /> {t('common.share', { defaultValue: 'Share' })}
          </Button>
          <Button
            variant="default"
            size="sm"
            disabled={!hasGarments}
            onClick={() => setDressingRoomOpen(true)}
            className="group rounded-full h-auto text-xs font-semibold inline-flex items-center gap-2 px-4 py-[5px] leading-[22px] shadow-xs !bg-[#111315] !text-white border border-[#111315] dark:border-white/20 hover:!bg-[var(--primary-color)] hover:!border-[var(--primary-color)] hover:!text-white transition-all"
            data-testid="planner-open-dressing-room-3d-btn"
          >
            <Sparkles className="!h-3.5 !w-3.5 text-sky-400 group-hover:text-sky-300 transition-colors" />{' '}
            {t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
          </Button>
        </div>
      </div>

      {!hasGarments ? (
        <div
          className="rounded-[12px] border border-dashed border-border bg-stone-50/60 py-12 px-6 text-center flex flex-col items-center gap-3"
          data-testid="planner-empty-state"
        >
          <Sparkles className="h-10 w-10 text-[var(--primary-color)] opacity-80" />
          <h3 className="text-base font-extrabold text-[var(--dark-color)]">
            {t('stylist.emptyPlannerTitle', { defaultValue: 'No garments selected yet' })}
          </h3>
          <p className="text-xs text-[var(--muted-foreground)] max-w-sm">
            {t('stylist.emptyPlannerDesc', {
              defaultValue: 'Add items to your closet or select pieces above to preview your outfit live.',
            })}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-1">
            <div className="relative w-full h-full bg-gradient-to-b from-stone-50/70 via-stone-100/60 to-stone-200/50 dark:from-slate-900/80 dark:via-slate-900/60 dark:to-slate-800/80 rounded-[12px] overflow-hidden border border-border aspect-[4/5]">
              <AvatarViewer
                shapeParams={user?.avatar_shape_params || {}}
                measurements={user?.body_measurements || user?.measurements}
                skinColor={user?.skin_tone}
                sex={user?.gender || user?.sex || 'female'}
                hair={user?.hair}
                outfitItems={resolvedOutfitItems}
                weather={plannerOutfit?.weather || null}
                occasion={plannerOutfit?.occasion || plannerOutfit?.prompt || 'daily'}
                closetItems={closetItems}
                onReplaceItem={onReplaceItem}
                interactive={true}
                enable3DTryOn={false}
                showAestheticNotice={false}
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <div className="flex flex-col justify-between gap-6">
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-xl font-extrabold text-[var(--dark-color)] leading-[30px]">
                    {displayTitle}
                  </h3>
                  <div className="mt-1">
                    <HarmonyBadge
                      colors={detailColors.length > 0 ? detailColors : [{ name: 'Neutral' }, { name: 'Earthy' }]}
                      evaluation={plannerEvaluation}
                    />
                  </div>
                </div>

                {displayDescription && (
                  <p className="text-sm text-[var(--text-color)] leading-6 font-semibold">
                    {displayDescription}
                  </p>
                )}

                {(plannerEvaluation || plannerOutfit?.aesthetic_evaluation) &&
                  ((Array.isArray((plannerEvaluation || plannerOutfit?.aesthetic_evaluation).issues) &&
                    (plannerEvaluation || plannerOutfit?.aesthetic_evaluation).issues.length > 0) ||
                    (plannerEvaluation || plannerOutfit?.aesthetic_evaluation).wardrobe_gap_note) && (
                    <OutfitAestheticNotice
                      evaluation={plannerEvaluation || plannerOutfit?.aesthetic_evaluation}
                      defaultExpanded={true}
                      onReplaceItem={onReplaceItem}
                    />
                  )}

                <Separator />

                <div className="flex flex-col gap-2 text-xs text-[var(--muted-foreground)]">
                  <div className="flex items-center gap-2">
                    <CalIcon className="h-4 w-4 text-[var(--primary-color)]" />
                    <span className="font-bold text-[var(--text-color)]">
                      {displayDate}
                      {plannerOutfit?.usage?.time ? ` · ${plannerOutfit.usage.time}` : ''}
                    </span>
                  </div>
                  {weatherText && (
                    <div className="flex items-center gap-2">
                      <CloudSun className="h-4 w-4 text-[var(--primary-color)]" />
                      <span className="font-bold text-[var(--text-color)]">{weatherText}</span>
                    </div>
                  )}
                  {plannerOutfit?.usage?.location && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[var(--primary-color)]" />
                      <span className="overflow-hidden text-ellipsis whitespace-nowrap font-bold text-[var(--text-color)]">
                        {plannerOutfit.usage.location}
                      </span>
                    </div>
                  )}
                </div>

                <Separator />

                <Tabs defaultValue="pieces" className="w-full">
                  <TabsList className="inline-flex items-center gap-0 bg-[var(--accent-beige)] border border-[#ebebeb] rounded-full p-1 mb-5 w-fit">
                    <TabsTrigger
                      value="pieces"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#6b655c] bg-transparent border-none rounded-full px-4 py-1.5 transition-colors duration-180 hover:text-[#24211d] data-[state=active]:bg-white data-[state=active]:text-[#24211d] data-[state=active]:shadow-sm"
                    >
                      {t('outfits.piecesTab', { defaultValue: 'Pieces' })}
                    </TabsTrigger>
                    <TabsTrigger
                      value="metrics"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#6b655c] bg-transparent border-none rounded-full px-4 py-1.5 transition-colors duration-180 hover:text-[#24211d] data-[state=active]:bg-white data-[state=active]:text-[#24211d] data-[state=active]:shadow-sm"
                    >
                      <span>{t('outfits.metricsTabLabel', { defaultValue: 'Metrics' })}</span>
                      <span className="tabular-nums text-[#6b655c] [[data-state=active]_&]:text-[#2f4a3d] [[data-state=active]_&]:font-bold">
                        ={overallMatchingGrade || 85}%
                      </span>
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="pieces" className="w-full">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-color)] mb-3.5">
                      {t('outfits.outfitPieces', { defaultValue: 'Outfit Pieces' })}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 max-[420px]:grid-cols-1 gap-3">
                      {rawGarments.map((g, idx) => {
                        const cid = g?.closet_item_id || g?.id;
                        const closetItem = (closetItems || []).find(
                          (it) => it && (it.id === cid || it._id === cid)
                        );
                        const imgUrl = resolveMediaUrl(
                          bestImageUrl(closetItem) || g?.image_url || g?.clean_image_url || closetItem?.image_url
                        );
                        return (
                          <div
                            key={`${cid || 'piece'}-${g?.role || idx}`}
                            onClick={() => {
                              if (cid) {
                                navigate(`/closet/${cid}`, {
                                  state: {
                                    fromOutfits: true,
                                  },
                                });
                              }
                            }}
                            className="bg-white border border-[#ccc] rounded-[12px] p-3.5 flex items-center gap-3 cursor-pointer transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.1)] hover:-translate-y-0.5 group"
                          >
                            <div className="w-12 h-12 rounded-xl bg-[var(--primary-shadow)] text-[var(--primary-color)] flex items-center justify-center flex-shrink-0 overflow-hidden">
                              <PieceThumbnail
                                imgUrl={imgUrl}
                                alt={g?.title || closetItem?.title || ''}
                                role={g?.role}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--primary-color)] mb-0.5">
                                {labelForRole(g?.role, t, closetItem || g)}
                              </div>
                              <div className="text-[13px] font-semibold text-[var(--text-color)] overflow-hidden text-ellipsis whitespace-nowrap">
                                {g?.title ||
                                  g?.description ||
                                  closetItem?.title ||
                                  closetItem?.name ||
                                  t('addItem.preflight.untitled', { defaultValue: 'Garment' })}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0 transition-all duration-180 group-hover:text-[var(--primary-color)] group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                          </div>
                        );
                      })}
                    </div>
                  </TabsContent>

                  <TabsContent value="metrics" className="w-full">
                    <div className="grid grid-cols-3 max-[480px]:grid-cols-1 gap-3 mb-[15px]">
                      <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
                        <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
                          {t('outfits.styleLabel', { defaultValue: 'Style' })}
                        </div>
                        <div className="text-base font-bold text-[#1c1f1d]">
                          {labelForDressCode(
                            determineOutfitStyle(plannerOutfit, closetItems).toLowerCase(),
                            t
                          )}
                        </div>
                      </div>
                      <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
                        <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
                          {t('outfits.wornLabel', { defaultValue: 'Times Worn' })}
                        </div>
                        <div className="text-base font-bold text-[#1c1f1d]">
                          {plannerOutfit?.use_count || 0}
                        </div>
                      </div>
                      <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
                        <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
                          {t('outfits.valueLabel', { defaultValue: 'Total Value' })}
                        </div>
                        <div className="text-base font-bold text-[#1c1f1d]">
                          {t('common.currencyFormat', {
                            defaultValue: '${{val}}',
                            val: calculateOutfitValue(plannerOutfit, closetItems).toFixed(2),
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-[18px]">
                      {[
                        {
                          label: t('outfits.metrics.color', { defaultValue: 'Color Matching' }),
                          val: detailMetrics?.color || 0,
                        },
                        {
                          label: t('outfits.metrics.pattern', { defaultValue: 'Pattern Matching' }),
                          val: detailMetrics?.pattern || 0,
                        },
                        {
                          label: t('outfits.metrics.fit', { defaultValue: 'Body Fitting' }),
                          val: detailMetrics?.fit || 0,
                        },
                        {
                          label: t('outfits.metrics.weather', { defaultValue: 'Match to Weather' }),
                          val: detailMetrics?.weather || 0,
                        },
                        {
                          label: t('outfits.metrics.event', { defaultValue: 'Match to Event' }),
                          val: detailMetrics?.event || 0,
                        },
                        {
                          label: t('outfits.metrics.location', { defaultValue: 'Match to Location' }),
                          val: detailMetrics?.location || 0,
                        },
                      ].map((m, idx) => (
                        <div key={idx} className="flex flex-col gap-1.5">
                          <div className="flex justify-between items-baseline">
                            <span className="text-[12px] font-medium text-text-brand">{m.label}</span>
                            <span className="text-[12px] font-bold text-dark-brand tabular-nums">{m.val}%</span>
                          </div>
                          <div className="h-1.5 w-full bg-[var(--accent-beige)] rounded-full overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full bg-[var(--primary-color)] transition-[width] duration-600 ease-in-out',
                                m.val < 50 && '!bg-[#7fb0a3]',
                                m.val >= 50 && m.val < 80 && '!bg-[#4e9382]'
                              )}
                              style={{ width: `${m.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            </div>
          </div>
        </div>
      )}

      {shareOutfitObj && (
        <ShareOutfitModal open={shareOpen} onOpenChange={setShareOpen} outfit={shareOutfitObj} />
      )}

      {dressingRoomOpen && hasGarments && (
        <DressingRoom3D
          open={dressingRoomOpen}
          onOpenChange={setDressingRoomOpen}
          outfit={shareOutfitObj}
          outfitItems={resolvedOutfitItems}
          measurements={user?.body_measurements || user?.measurements}
          sex={user?.gender || user?.sex || 'female'}
          skinColor={user?.skin_tone}
          hair={user?.hair}
          shapeParams={user?.avatar_shape_params || {}}
          weather={plannerOutfit?.weather || null}
          occasion={plannerOutfit?.occasion || plannerOutfit?.prompt || 'daily'}
          closetItems={closetItems}
          onReplaceItem={onReplaceItem}
        />
      )}
    </div>
  );
}
