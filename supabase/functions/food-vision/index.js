// Food photo analysis for Meals (not deployed until the owner approves it).
// A signed-in person sends one photo they agreed to upload; Claude returns
// either the foods on a plate (one row each, with a portion estimate) or the
// values on a nutrition label. Nothing is saved here: the app shows the result
// for review and logs only what the person confirms.
// Needs the secret ANTHROPIC_API_KEY. Without it the function answers 503 and
// the app keeps its on-device scanner.
import Anthropic from 'npm:@anthropic-ai/sdk';

const env = name => Deno.env.get(name) || '';
const DAILY_LIMIT = 40;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body, status = 200) => Response.json(body, { status, headers: cors });

const n = { type: ['number', 'null'] };
const MEAL_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['items', 'question', 'question_options', 'note'],
  properties: {
    items: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['name', 'grams', 'grams_low', 'grams_high', 'kcal_100g', 'protein_100g', 'carbs_100g', 'fat_100g', 'assumption'],
      properties: { name: { type: 'string' }, grams: { type: 'number' }, grams_low: n, grams_high: n,
        kcal_100g: { type: 'number' }, protein_100g: { type: 'number' }, carbs_100g: { type: 'number' }, fat_100g: { type: 'number' },
        assumption: { type: ['string', 'null'] } } } },
    question: { type: ['string', 'null'] },
    question_options: { type: 'array', items: { type: 'string' } },
    note: { type: ['string', 'null'] },
  },
};
const LABEL_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['readable', 'name', 'basis', 'serving_amount', 'kcal', 'protein', 'carbs', 'fat', 'sugar', 'saturated_fat', 'salt', 'barcode'],
  properties: { readable: { type: 'boolean' }, name: { type: ['string', 'null'] },
    basis: { type: 'string', enum: ['100g', '100ml', 'serving'] }, serving_amount: n,
    kcal: n, protein: n, carbs: n, fat: n, sugar: n, saturated_fat: n, salt: n, barcode: { type: ['string', 'null'] } },
};
const MEAL_PROMPT = `You estimate what is in a meal photo for a calorie tracker. The person reviews and corrects every row before anything is logged.
List each separately visible food as its own row (chicken, rice and vegetables are three rows). Use common names in the language of the person's note, or English.
For each row give your best portion in grams with a plausible low/high range, and typical nutrition per 100 g for that food as prepared (cooked rice, grilled chicken, and so on).
Judge size from plate, cutlery, hands and packaging. Mention in "assumption" only what changes the calories a lot (fried vs grilled, sauce, skin on, oil).
If one short question would change the estimate a lot (for example "Was it cooked in oil?"), put it in "question" with 2-4 short answer options; otherwise null and an empty list.
If there is no food in the photo, return no items and say so in "note".`;
const LABEL_PROMPT = `Read the nutrition facts table in this photo for a calorie tracker. Copy the printed numbers exactly; never estimate.
Use the per 100 g (or 100 ml) column when there is one; otherwise per serving, with the serving size in serving_amount (grams or ml).
Energy in kcal (not kJ). Keep fat separate from saturated fat and carbohydrates separate from sugars. Decimal commas are decimal points.
A value that is printed as 0 is 0; a value you cannot read is null. If no nutrition table is readable, set readable to false.
Also give the product name if printed, and the barcode digits if a barcode number is legible.`;

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!env('ANTHROPIC_API_KEY')) return reply({ error: 'not_configured' }, 503);
  // Who is asking: the person's own session token.
  const auth = request.headers.get('authorization') || '';
  const who = await fetch(env('SUPABASE_URL') + '/auth/v1/user', { headers: { Authorization: auth, apikey: env('SUPABASE_ANON_KEY') }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  const user = who?.ok ? await who.json() : null;
  if (!user?.id) return reply({ error: 'sign_in' }, 401);
  let body;
  try { body = await request.json(); } catch { return reply({ error: 'bad_request' }, 400); }
  const mode = body?.mode === 'label' ? 'label' : 'meal';
  const image = typeof body?.image === 'string' ? body.image : '';
  const media = ['image/jpeg', 'image/png', 'image/webp'].includes(body?.media_type) ? body.media_type : '';
  if (!media || !/^[A-Za-z0-9+/]+=*$/.test(image) || image.length > 7_000_000) return reply({ error: 'bad_image' }, 400);
  const note = String(body?.note || '').slice(0, 300);
  // Daily limit per person, counted by the database.
  const quota = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/claim_food_vision', { method: 'POST',
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user: user.id, p_limit: DAILY_LIMIT }), signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!quota?.ok) return reply({ error: 'unavailable' }, 503);
  if ((await quota.json()) !== true) return reply({ error: 'limit', limit: DAILY_LIMIT }, 429);

  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') });
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: mode === 'label' ? LABEL_SCHEMA : MEAL_SCHEMA } },
      system: mode === 'label' ? LABEL_PROMPT : MEAL_PROMPT,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: media, data: image } },
        { type: 'text', text: note ? 'Note from the person: ' + note : (mode === 'label' ? 'Read the label.' : 'What is in this meal?') },
      ] }],
    });
    if (response.stop_reason === 'refusal') return reply({ error: 'declined' }, 422);
    const text = response.content.find(block => block.type === 'text')?.text;
    if (!text) return reply({ error: 'empty' }, 502);
    return reply({ mode, result: JSON.parse(text) });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return reply({ error: 'busy' }, 503);
    if (error instanceof Anthropic.APIError) return reply({ error: 'ai_error', status: error.status }, 502);
    return reply({ error: 'unavailable' }, 503);
  }
});
