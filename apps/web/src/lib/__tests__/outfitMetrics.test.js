import {
  calculateOutfitValue,
  determineOutfitStyle,
  extractEvaluationMetrics,
  calculateOverallMatchingGrade,
} from '@/lib/outfitMetrics';

describe('outfitMetrics helpers', () => {
  const closetItems = [
    {
      id: 'item-1',
      name: 'Black Cashmere Sweater',
      color: 'black',
      pattern: 'solid',
      size: 'M',
      season: ['winter'],
      dress_code: 'smart-casual',
      purchase_price_cents: 12000,
    },
    {
      _id: 'item-2',
      name: 'White Chino Pants',
      colors: [{ name: 'white' }],
      pattern: 'plain',
      size: 'M',
      season: 'fall',
      dress_code: 'smart-casual',
      price_cents: 8500,
    },
    {
      id: 'item-3',
      name: 'Floral Summer Shorts',
      color: 'coral',
      pattern: 'floral',
      size: 'L',
      season: ['summer'],
      dress_code: 'sporty',
      purchase_price_cents: 4500,
    },
    {
      id: 'item-4',
      name: 'Striped Linen Shirt',
      color: 'turquoise',
      pattern: 'striped',
      size: 'S',
      season: ['summer'],
      dress_code: 'casual',
      purchase_price_cents: 6000,
    },
  ];

  describe('calculateOutfitValue', () => {
    it('returns 0 for null or empty outfits', () => {
      expect(calculateOutfitValue(null, closetItems)).toBe(0);
      expect(calculateOutfitValue({}, closetItems)).toBe(0);
      expect(calculateOutfitValue({ garments: [] }, closetItems)).toBe(0);
    });

    it('sums purchase_price_cents and price_cents matching by id and _id across garments and items fallback', () => {
      const outfit = {
        garments: [
          { closet_item_id: 'item-1', role: 'top' },
          { id: 'item-2', role: 'bottom' },
        ],
      };
      expect(calculateOutfitValue(outfit, closetItems)).toBe(205);

      const itemsFallbackOutfit = {
        garments: [],
        items: [{ closet_item_id: 'item-3', role: 'bottom' }],
      };
      expect(calculateOutfitValue(itemsFallbackOutfit, closetItems)).toBe(45);
    });
  });

  describe('determineOutfitStyle', () => {
    it('returns dominant dress_code capitalized, defaulting to Casual', () => {
      expect(determineOutfitStyle(null, closetItems)).toBe('Casual');
      expect(determineOutfitStyle({ garments: [] }, closetItems)).toBe('Casual');

      const outfit = {
        garments: [
          { closet_item_id: 'item-1', role: 'top' },
          { id: 'item-2', role: 'bottom' },
          { closet_item_id: 'item-4', role: 'outerwear' },
        ],
      };
      expect(determineOutfitStyle(outfit, closetItems)).toBe('Smart-casual');
    });
  });

  describe('extractEvaluationMetrics and calculateOverallMatchingGrade', () => {
    it('returns null metrics and 0 grade when evaluation is null or missing metrics', () => {
      expect(extractEvaluationMetrics(null)).toBeNull();
      expect(extractEvaluationMetrics({})).toBeNull();
      expect(calculateOverallMatchingGrade(null)).toBe(0);
    });

    it('extracts canonical 6-dimension metrics and uses backend overall grade', () => {
      const evalPayload = {
        harmony_score: 95,
        metrics: {
          color: 98,
          pattern: 95,
          fit: 98,
          weather: 92,
          event: 95,
          location: 90,
          overall: 95,
        },
      };
      const metrics = extractEvaluationMetrics(evalPayload);
      expect(metrics).toEqual({
        color: 98,
        pattern: 95,
        fit: 98,
        weather: 92,
        event: 95,
        location: 90,
        overall: 95,
      });
      expect(calculateOverallMatchingGrade(metrics)).toBe(95);
    });

    it('clamps out-of-range values and falls back to 6-dimension average when overall is omitted', () => {
      const metrics = extractEvaluationMetrics({
        metrics: {
          color: 105,
          pattern: 65,
          fit: 85,
          weather: -5,
          event: 75,
          location: 45,
        },
      });
      expect(metrics.color).toBe(100);
      expect(metrics.weather).toBe(0);
      expect(calculateOverallMatchingGrade({
        color: 90,
        pattern: 65,
        fit: 85,
        weather: 60,
        event: 75,
        location: 45,
      })).toBe(70);
    });
  });
});
