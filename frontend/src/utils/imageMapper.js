/**
 * Verified local WebP photograph mapping for commonly used foods and exercises,
 * plus deterministic client-side portion scaling.
 * Returns null cleanly when no genuinely matching photograph exists so UI renders
 * a neutral placeholder instead of unrelated or cartoon imagery.
 */

export const DEFAULT_FOOD_IMAGE = null;
export const DEFAULT_EXERCISE_IMAGE = null;

export const FOOD_PHOTO_RULES = [
  [/besan chilla/i, '/images/foods/besan_chilla.webp'],
  [/pesarattu/i, '/images/foods/pesarattu.webp'],
  [/masala dosa|plain dosa|rava dosa|set dosa|ragi dosa|dosa\b/i, '/images/foods/dosa.webp'],
  [/steamed idli|idli with sambar|idli\b/i, '/images/foods/idli.webp'],
  [/medu vada/i, '/images/foods/medu_vada.webp'],
  [/onion uttapam|uttapam/i, '/images/foods/onion_uttapam.webp'],
  [/appam/i, '/images/foods/appam_stew.webp'],
  [/puttu/i, '/images/foods/puttu_kadala.webp'],
  [/coconut chutney/i, '/images/foods/coconut_chutney.webp'],
  [/pappu charu/i, '/images/foods/pappu_charu.webp'],
  [/sambar\b/i, '/images/foods/sambar.webp'],
  [/rasam\b/i, '/images/foods/rasam.webp'],
  [/ulavacharu/i, '/images/foods/ulavacharu.webp'],
  [/gongura/i, '/images/foods/gongura_pachadi.webp'],
  [/punugulu/i, '/images/foods/punugulu.webp'],
  [/pulihora/i, '/images/foods/pulihora.webp'],
  [/gutti vankaya/i, '/images/foods/gutti_vankaya.webp'],
  [/kodi pulao/i, '/images/foods/kodi_pulao.webp'],
  [/natu kodi/i, '/images/foods/natu_kodi.webp'],
  [/uggani/i, '/images/foods/uggani_bajji.webp'],
  [/ragi sangati/i, '/images/foods/ragi_sangati.webp'],
  [/bobbatlu/i, '/images/foods/bobbatlu.webp'],
  [/bisi bele bath/i, '/images/foods/bisi_bele_bath.webp'],
  [/curd rice/i, '/images/foods/curd_rice.webp'],
  [/lemon rice/i, '/images/foods/lemon_rice.webp'],
  [/tomato rice/i, '/images/foods/tomato_rice.webp'],
  [/vegetable pulao/i, '/images/foods/veg_pulao.webp'],
  [/soya pulao/i, '/images/foods/soya_pulao.webp'],
  [/biryani/i, '/images/foods/chicken_biryani.webp'],
  [/paneer tikka roll/i, '/images/foods/paneer_roll.webp'],
  [/paneer tikka/i, '/images/foods/paneer_tikka.webp'],
  [/paneer bhurji/i, '/images/foods/paneer_bhurji.webp'],
  [/paneer butter masala|kadai paneer|shahi paneer|matar paneer/i, '/images/foods/paneer_butter_masala.webp'],
  [/palak paneer/i, '/images/foods/palak_paneer.webp'],
  [/\btofu\b/i, '/images/foods/tofu.webp'],
  [/\bpaneer\b/i, '/images/foods/paneer.webp'],
  [/butter chicken/i, '/images/foods/butter_chicken.webp'],
  [/chicken salad bowl/i, '/images/foods/chicken_salad_bowl.webp'],
  [/chicken rice bowl/i, '/images/foods/chicken_rice_bowl.webp'],
  [/chicken curry/i, '/images/foods/chicken_curry.webp'],
  [/mutton curry/i, '/images/foods/mutton_curry.webp'],
  [/tandoori chicken/i, '/images/foods/tandoori_chicken.webp'],
  [/chicken breast|grilled chicken|chicken thigh/i, '/images/foods/grilled_chicken.webp'],
  [/mackerel/i, '/images/foods/grilled_mackerel.webp'],
  [/baked fish/i, '/images/foods/baked_fish.webp'],
  [/salmon/i, '/images/foods/salmon.webp'],
  [/fish curry|machher jhol/i, '/images/foods/fish_curry.webp'],
  [/prawn|shrimp/i, '/images/foods/prawns.webp'],
  [/egg whites/i, '/images/foods/egg_whites.webp'],
  [/egg bhurji/i, '/images/foods/egg_bhurji.webp'],
  [/egg curry/i, '/images/foods/egg_curry.webp'],
  [/bread omelette/i, '/images/foods/bread_omelette.webp'],
  [/boiled egg/i, '/images/foods/boiled_egg.webp'],
  [/omelette/i, '/images/foods/omelette.webp'],
  [/brown rice/i, '/images/foods/brown_rice.webp'],
  [/fried rice/i, '/images/foods/fried_rice.webp'],
  [/steamed white rice|basmati jeera rice|white rice/i, '/images/foods/white_rice.webp'],
  [/khichdi/i, '/images/foods/khichdi.webp'],
  [/pongal/i, '/images/foods/pongal.webp'],
  [/\bpoha\b/i, '/images/foods/poha.webp'],
  [/\bupma\b/i, '/images/foods/upma.webp'],
  [/daliya/i, '/images/foods/daliya.webp'],
  [/ragi malt/i, '/images/foods/ragi_malt.webp'],
  [/cornflakes/i, '/images/foods/cornflakes.webp'],
  [/\boats\b|oatmeal/i, '/images/foods/oats.webp'],
  [/quinoa/i, '/images/foods/quinoa.webp'],
  [/butter naan/i, '/images/foods/butter_naan.webp'],
  [/jowar bhakri/i, '/images/foods/jowar_bhakri.webp'],
  [/bajra roti/i, '/images/foods/bajra_roti.webp'],
  [/missi roti/i, '/images/foods/missi_roti.webp'],
  [/chapati|whole wheat roti|tandoori roti/i, '/images/foods/roti.webp'],
  [/sattu stuffed paratha/i, '/images/foods/sattu_paratha.webp'],
  [/paratha/i, '/images/foods/paratha.webp'],
  [/thepla/i, '/images/foods/methi_thepla.webp'],
  [/thalipeeth/i, '/images/foods/thalipeeth.webp'],
  [/luchi/i, '/images/foods/luchi_aloo_dum.webp'],
  [/puri bhaji/i, '/images/foods/puri_bhaji.webp'],
  [/litti/i, '/images/foods/litti_chokha.webp'],
  [/dal makhani/i, '/images/foods/dal_makhani.webp'],
  [/rajma/i, '/images/foods/rajma.webp'],
  [/chana masala|pindi chole/i, '/images/foods/chana_masala.webp'],
  [/roasted chana/i, '/images/foods/roasted_chana.webp'],
  [/chole bhature/i, '/images/foods/chole_bhature.webp'],
  [/soya chaap/i, '/images/foods/soya_chaap.webp'],
  [/soya chunks/i, '/images/foods/soya_chunks.webp'],
  [/sprouted moong/i, '/images/foods/sprouts_salad.webp'],
  [/moong dal|toor dal|masoor dal|chana dal|dal tadka|tomato pappu|cholar dal/i, '/images/foods/dal.webp'],
  [/baingan bharta/i, '/images/foods/baingan_bharta.webp'],
  [/kadhi pakora/i, '/images/foods/kadhi_pakora.webp'],
  [/lauki chana/i, '/images/foods/lauki_chana.webp'],
  [/mixed vegetable sabzi/i, '/images/foods/mixed_veg_sabzi.webp'],
  [/aloo posto/i, '/images/foods/aloo_posto.webp'],
  [/sweet potato/i, '/images/foods/sweet_potato.webp'],
  [/bhindi/i, '/images/foods/bhindi.webp'],
  [/aloo gobi/i, '/images/foods/aloo_gobi.webp'],
  [/green salad|chickpea salad|kachumber/i, '/images/foods/salad.webp'],
  [/curd|dahi|greek yogurt|yogurt/i, '/images/foods/curd.webp'],
  [/toned milk|skim milk|whole cow milk|\bmilk\b/i, '/images/foods/milk.webp'],
  [/cheddar/i, '/images/foods/cheddar_cheese.webp'],
  [/desi ghee/i, '/images/foods/ghee.webp'],
  [/peanut butter.*toast/i, '/images/foods/pb_toast.webp'],
  [/peanut butter/i, '/images/foods/peanut_butter.webp'],
  [/^butter/i, '/images/foods/butter.webp'],
  [/chia seed/i, '/images/foods/chia_seeds.webp'],
  [/flaxseed/i, '/images/foods/flaxseeds.webp'],
  [/pumpkin seed/i, '/images/foods/pumpkin_seeds.webp'],
  [/cashew/i, '/images/foods/cashews.webp'],
  [/makhana/i, '/images/foods/makhana.webp'],
  [/almond/i, '/images/foods/almonds.webp'],
  [/roasted peanut/i, '/images/foods/peanuts.webp'],
  [/walnut/i, '/images/foods/walnuts.webp'],
  [/sweet corn chaat/i, '/images/foods/corn_chaat.webp'],
  [/murmura/i, '/images/foods/murmura_chivda.webp'],
  [/jhal muri/i, '/images/foods/jhal_muri.webp'],
  [/dhokla/i, '/images/foods/dhokla.webp'],
  [/khandvi/i, '/images/foods/khandvi.webp'],
  [/misal pav/i, '/images/foods/misal_pav.webp'],
  [/sattu drink/i, '/images/foods/sattu_drink.webp'],
  [/chaas|buttermilk/i, '/images/foods/chaas.webp'],
  [/lassi/i, '/images/foods/sweet_lassi.webp'],
  [/nimbu pani/i, '/images/foods/nimbu_pani.webp'],
  [/masala chai|\bchai\b/i, '/images/foods/masala_chai.webp'],
  [/coffee/i, '/images/foods/coffee.webp'],
  [/coconut water/i, '/images/foods/coconut_water.webp'],
  [/thali/i, '/images/foods/indian_thali.webp'],
  [/tomato basil soup/i, '/images/foods/tomato_soup.webp'],
  [/chicken vegetable soup/i, '/images/foods/chicken_soup.webp'],
  [/\bapple\b/i, '/images/foods/apple.webp'],
  [/\bbanana\b/i, '/images/foods/banana.webp'],
  [/\bpapaya\b/i, '/images/foods/papaya.webp'],
  [/\bkiwi\b/i, '/images/foods/kiwi.webp'],
  [/\bpear\b/i, '/images/foods/pear.webp'],
  [/\bmango\b/i, '/images/foods/mango.webp'],
  [/\bguava\b/i, '/images/foods/guava.webp'],
  [/\borange\b/i, '/images/foods/orange.webp'],
  [/pomegranate/i, '/images/foods/pomegranate.webp'],
  [/watermelon/i, '/images/foods/watermelon.webp'],
  [/strawberry/i, '/images/foods/strawberry.webp'],
  [/pineapple/i, '/images/foods/pineapple.webp'],
  [/\bgrapes\b/i, '/images/foods/grapes.webp'],
  [/avocado/i, '/images/foods/avocado.webp'],
  [/broccoli/i, '/images/foods/broccoli.webp'],
  [/spinach/i, '/images/foods/spinach.webp'],
  [/carrot/i, '/images/foods/carrot.webp'],
  [/cucumber/i, '/images/foods/cucumber.webp'],
  [/boiled potato/i, '/images/foods/potato.webp'],
  [/^tomato\b|fresh raw/i, '/images/foods/tomato.webp'],
  [/vada pav/i, '/images/foods/vada_pav.webp'],
  [/pav bhaji/i, '/images/foods/pav_bhaji.webp'],
  [/samosa/i, '/images/foods/samosa.webp'],
  [/pani puri|golgappa/i, '/images/foods/pani_puri.webp'],
  [/gulab jamun/i, '/images/foods/gulab_jamun.webp'],
  [/rasgulla/i, '/images/foods/rasgulla.webp'],
  [/rice kheer|payasam/i, '/images/foods/rice_kheer.webp'],
  [/besan ladoo/i, '/images/foods/besan_ladoo.webp'],
  [/noodle|maggi/i, '/images/foods/noodles.webp'],
  [/pasta/i, '/images/foods/pasta.webp'],
  [/sandwich/i, '/images/foods/sandwich.webp'],
  [/wheat bread|sandwich bread/i, '/images/foods/bread.webp'],
  [/pizza/i, '/images/foods/pizza.webp'],
  [/french fries/i, '/images/foods/french_fries.webp'],
  [/dark chocolate/i, '/images/foods/dark_chocolate.webp'],
  [/whey protein/i, '/images/foods/smoothie_shake.webp'],
];

export const EXERCISE_PHOTO_RULES = [
  [/sumo squat/i, '/images/exercises/sumo_squat.webp'],
  [/goblet squat/i, '/images/exercises/goblet_squat.webp'],
  [/bodyweight squat|barbell.*squat|air squat|\bsquat\b/i, '/images/exercises/squat.webp'],
  [/glute bridge/i, '/images/exercises/glute_bridge.webp'],
  [/calf raise/i, '/images/exercises/calf_raise.webp'],
  [/lunge/i, '/images/exercises/lunge.webp'],
  [/leg press/i, '/images/exercises/leg_press.webp'],
  [/push-?up/i, '/images/exercises/pushup.webp'],
  [/dumbbell chest press/i, '/images/exercises/dumbbell_chest_press.webp'],
  [/bench press/i, '/images/exercises/bench_press.webp'],
  [/tricep dip/i, '/images/exercises/tricep_dip.webp'],
  [/pull-?up|chin-?up/i, '/images/exercises/pullup.webp'],
  [/lat pulldown/i, '/images/exercises/lat_pulldown.webp'],
  [/bent-over barbell row/i, '/images/exercises/barbell_row.webp'],
  [/deadlift|rdl/i, '/images/exercises/deadlift.webp'],
  [/resistance band.*row|band row/i, '/images/exercises/band_row.webp'],
  [/lateral raise/i, '/images/exercises/lateral_raise.webp'],
  [/bicep curl/i, '/images/exercises/bicep_curl.webp'],
  [/shoulder press|overhead press|military press/i, '/images/exercises/shoulder_press.webp'],
  [/mountain climber/i, '/images/exercises/mountain_climber.webp'],
  [/russian twist/i, '/images/exercises/russian_twist.webp'],
  [/plank/i, '/images/exercises/plank.webp'],
  [/crunch/i, '/images/exercises/crunch.webp'],
  [/jumping jack/i, '/images/exercises/jumping_jacks.webp'],
  [/burpee/i, '/images/exercises/burpee.webp'],
  [/jog|running|walk/i, '/images/exercises/jogging.webp'],
  [/cycling|stationary.*bike/i, '/images/exercises/cycling.webp'],
  [/downward.*dog/i, '/images/exercises/downward_dog.webp'],
  [/surya namaskar|sun salutation/i, '/images/exercises/surya_namaskar.webp'],
  [/mobility|stretch|cooldown|cat-cow|child pose/i, '/images/exercises/yoga_stretch.webp'],
  [/kettlebell/i, '/images/exercises/kettlebell.webp'],
];

export function getFoodImageUrl(name = '', category = '', explicitUrl = '') {
  if (
    explicitUrl &&
    typeof explicitUrl === 'string' &&
    explicitUrl.trim() &&
    !explicitUrl.trim().endsWith('.svg')
  ) {
    return explicitUrl.trim();
  }
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  // Avoid matching generic category strings like "Eggs & Dairy"
  for (const [pattern, path] of FOOD_PHOTO_RULES) {
    if (pattern.test(cleanName)) return path;
  }
  return null;
}

export function getExerciseImageUrl(name = '', _muscleGroup = '', explicitUrl = '') {
  if (
    explicitUrl &&
    typeof explicitUrl === 'string' &&
    explicitUrl.trim() &&
    !explicitUrl.trim().endsWith('.svg')
  ) {
    return explicitUrl.trim();
  }
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  for (const [pattern, path] of EXERCISE_PHOTO_RULES) {
    if (pattern.test(cleanName)) return path;
  }
  return null;
}

export function scaleFoodPortion(food, quantity, unit) {
  const qty = Math.max(0.05, Number(quantity) || 1);
  const options = Array.isArray(food?.serving_options) ? food.serving_options : [];
  const baseGrams = food?.serving_grams ? Number(food.serving_grams) : null;

  let chosen = null;
  if (unit) {
    const clean = String(unit).trim().toLowerCase();
    chosen = options.find((opt) => {
      const ou = String(opt.unit || '').toLowerCase();
      return ou === clean || ou.replace(/s$/, '') === clean.replace(/s$/, '');
    });
  }
  if (!chosen && options.length > 0) chosen = options[0];

  const unitUsed = chosen?.unit || unit || food?.base_serving_unit || 'serving';
  const unitLower = String(unitUsed).toLowerCase();
  let estimatedGrams = null;
  let ratio = qty;

  if (unitLower === 'g' || unitLower === 'ml') {
    estimatedGrams = Math.round(qty * 10) / 10;
    ratio = baseGrams && baseGrams > 0 ? qty / baseGrams : qty / 100;
  } else if (chosen?.grams && baseGrams && baseGrams > 0) {
    estimatedGrams = Math.round(qty * Number(chosen.grams) * 10) / 10;
    ratio = estimatedGrams / baseGrams;
  } else {
    const baseAmt = Number(food?.base_serving_amount) > 0 ? Number(food.base_serving_amount) : 1;
    ratio = qty / baseAmt;
    if (baseGrams && baseGrams > 0) {
      estimatedGrams = Math.round(ratio * baseGrams * 10) / 10;
    }
  }

  return {
    quantity: Number.isInteger(qty) ? qty : Math.round(qty * 100) / 100,
    unit: unitUsed,
    estimatedGrams,
    calories: Math.round((Number(food?.calories || 0) * ratio) * 10) / 10,
    protein: Math.round((Number(food?.protein || 0) * ratio) * 10) / 10,
    carbohydrates: Math.round((Number(food?.carbohydrates || 0) * ratio) * 10) / 10,
    fats: Math.round((Number(food?.fats || 0) * ratio) * 10) / 10,
    fiber: Math.round((Number(food?.fiber || 0) * ratio) * 10) / 10,
    sugar: Math.round((Number(food?.sugar || 0) * ratio) * 10) / 10,
    sodium_mg: Math.round((Number(food?.sodium_mg || 0) * ratio) * 10) / 10,
  };
}
