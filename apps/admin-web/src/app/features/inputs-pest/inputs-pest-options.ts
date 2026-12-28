/**
 * The fixed choices the Super Admin mobile forms offer (origin/Dev: screens/inputs/*). They are saved as free text, so
 * a stored value outside these lists still shows and is kept. The incident crops narrow nothing (there is no list).
 */
export const INPUT_CATEGORIES = ['Pest control', 'Soil input', 'Bio-fungicide', 'Bio-bactericide', 'Bio-insecticide', 'Growth promoter', 'Botanical extract'] as const;
export const REFERRED_PESTS = ['Late Blight (Tomato)', 'Early Blight (Potato)', 'Powdery Mildew', 'Aphids & Thrips', 'Root Rot Complex', 'Fruit Borer', 'General Protection'] as const;
export const INPUT_CROP_CHOICES = ['All crops', 'Tomato, Cabbage', 'Potato, Tomato', 'Root crops', 'All vegetables'] as const;
export const PEST_CATEGORIES = ['Disease', 'Pest', 'Nematode', 'Weed'] as const;
export const GUIDE_TYPES = ['Preventive', 'Curative', 'Integrated Pest Management', 'Nutritional', 'Organic Treatment'] as const;
export const GROWING_STAGES = ['Vegetative stage', 'Flowering stage', 'Fruiting stage', 'Seedling stage', 'Maturity stage', 'All stages'] as const;
export const GUIDE_UNITS = ['mL/L', 'g/L', 'L/acre', 'kg/acre', 'g/plant', 'mL/plant'] as const;
export const INCIDENT_CROPS = ['Carrot', 'Cabbage'] as const;
