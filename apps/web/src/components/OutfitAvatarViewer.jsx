import React from 'react';
import AvatarViewer from './AvatarViewer2D';
import OutfitPiecePreview from './OutfitPiecePreview';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { isMaleGender } from '@/lib/gender';

export default function OutfitAvatarViewer({
  shapeParams,
  measurements,
  skinColor,
  hair,
  sex,
  outfitItemsMap,
  className = '',
  onItemClick,
  badgeContent,
  interactive = false,
  weather = null,
  occasion = 'daily',
  location = null,
  closetItems = null,
  onReplaceItem = null,
  showAestheticNotice = true,
  initialEvaluation = null,
  onEvaluationChange = null,
  children,
}) {
  const { user } = useAuth?.() || {};
  const effectiveSex = isMaleGender(sex || user?.gender || user?.sex) ? 'male' : 'female';

  return (
    <div className={cn("relative w-full aspect-[4/5] bg-secondary/10 shrink-0 overflow-hidden", className)}>
      {interactive ? (
        <AvatarViewer
          shapeParams={shapeParams}
          measurements={measurements}
          skinColor={skinColor}
          hair={hair}
          sex={effectiveSex}
          outfitItems={outfitItemsMap}
          onItemClick={onItemClick}
          interactive={true}
          weather={weather}
          occasion={occasion}
          location={location}
          closetItems={closetItems}
          onReplaceItem={onReplaceItem}
          showAestheticNotice={showAestheticNotice}
          initialEvaluation={initialEvaluation}
          onEvaluationChange={onEvaluationChange}
        />
      ) : (
        <OutfitPiecePreview
          outfitItems={outfitItemsMap}
          onItemClick={onItemClick}
          shapeParams={shapeParams}
          measurements={measurements}
          skinColor={skinColor}
          hair={hair}
          sex={effectiveSex}
          weather={weather}
          occasion={occasion}
          location={location}
          closetItems={closetItems}
          onReplaceItem={onReplaceItem}
          showAestheticNotice={showAestheticNotice}
          initialEvaluation={initialEvaluation}
          onEvaluationChange={onEvaluationChange}
        />
      )}
      {badgeContent && (
        <Badge className="absolute top-3 start-3 rounded-full caps-label bg-background/90 text-foreground border border-border backdrop-blur z-30">
          {badgeContent}
        </Badge>
      )}
      {children}
    </div>
  );
}
