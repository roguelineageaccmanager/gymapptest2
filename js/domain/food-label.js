const patterns = {
  kcal:/kcal/i, protein:/^\s*(?:proteine?|eiwei[ßs])/i, carbs:/kohlenhydrat|carbohydrat|carboidrati/i,
  fat:/^\s*(?:total\s+)?(?:fett|fat|grassi)(?=[/\s\d])/i,
};

export function labelColumns(text) {
  const header = text.replace(/(per|pro|je)\s+100\s+m[iI]\b/g,'$1 100 ml');
  const bases = [...header.matchAll(/(?:per|pro|je|\/)?\s*(100\s*(?:ml|g)\b|portion\b|serving\b)/gi)].map(m=>m[1].toLowerCase().replace(/\s/g,''));
  return [...new Set(bases.map(b=>b==='serving'?'portion':b))];
}

export function parseLabel(text, column) {
  const result = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^(\s*(?:fat|fett|protein|eiweiß|carbohydrate|kohlenhydrate))\s*([OlI])\s*(mg|g)\b/i,(_,name,letter,unit)=>name+' '+(letter.toUpperCase()==='O'?'0':'1')+' '+unit);
    for (const [field,pattern] of Object.entries(patterns)) {
      if (!pattern.test(line)) continue;
      const regex = field==='kcal' ? /(\d+(?:[.,]\d+)?)\s*kcal/gi : /(\d+(?:[.,]\d+)?)\s*(mg|g)\b/gi;
      const match = [...line.matchAll(regex)][column];
      if (field==='kcal' && match) {
        const kj=[...line.matchAll(/(\d+(?:[.,]\d+)?)\s*k(?:j|\))(?=[\s/]|$)/gi)][column];
        const expected=kj && Number(kj[1].replace(',','.'))/4.184;
        if(kj && Math.abs(Number(match[1].replace(',','.'))-expected)>Math.max(3,expected*0.12))continue;
      }
      if (match) result[field]=Number(match[1].replace(',','.'))/(match[2]?.toLowerCase()==='mg'?1000:1);
    }
  }
  return result;
}
