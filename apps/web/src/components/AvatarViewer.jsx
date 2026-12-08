import AvatarViewer2D from './AvatarViewer2D';
import { isMaleGender } from '@/lib/gender';

export default function AvatarViewer({
  shapeParams,
  measurements,
  sex = 'female',
  outfitItems = {},
  onItemClick,
  bodyPhotoUrl,
  skinColor,
  hair,
  showPointCloudMesh = false,
  interactive = false,
  enable3DTryOn = true,
  useBodyPhoto = false,
  weather = null,
  occasion = 'daily',
  location = null,
  closetItems = null,
  onReplaceItem = null,
  showAestheticNotice = true,
  onEvaluationChange = null,
}) {
  const effectiveSex = isMaleGender(sex) ? 'male' : 'female';
  return (
    <AvatarViewer2D
      shapeParams={shapeParams}
      measurements={measurements}
      sex={effectiveSex}
      outfitItems={outfitItems}
      onItemClick={onItemClick}
      bodyPhotoUrl={bodyPhotoUrl}
      skinColor={skinColor}
      hair={hair}
      showPointCloudMesh={showPointCloudMesh}
      interactive={interactive}
      enable3DTryOn={enable3DTryOn}
      useBodyPhoto={useBodyPhoto}
      weather={weather}
      occasion={occasion}
      location={location}
      closetItems={closetItems}
      onReplaceItem={onReplaceItem}
      showAestheticNotice={showAestheticNotice}
      onEvaluationChange={onEvaluationChange}
    />
  );
}
