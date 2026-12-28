export const stripStoragePrefix = 'qa-fa-numbered-strip:';
const lotKey = value => String(value ?? '').trim().toUpperCase().replace(/\s+/g,'');
const text = value => String(value ?? '').trim();

export function stripNo(value) {
 const match = /^(?:UNIT\s*#?\s*|#\s*)?(\d+)$/i.exec(text(value));
 const number = match && Number(match[1]);
 return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function numberedStrips(rows) {
 const lots = new Map();
 for (const row of rows) {
  const number = stripNo(row['#'] || row.No || row['No#']);
  const rawLot = text(row['LOT ID']);
  const lot = lotKey(rawLot);
  if (!lot || number === null) continue;
  const parent = /^([A-Z0-9-]+\.\d+)\s+\d{2}$/i.exec(rawLot)?.[1];
  const stripId = text(row['STRIP ID']), x = row.X, y = row.Y;
  const valid = stripId && text(x) && text(y);
  for (const key of parent ? [lot,lotKey(parent)] : [lot]) {
   if (!lots.has(key)) lots.set(key, {});
   const positions = lots.get(key);
   positions[number] = Object.hasOwn(positions, number) || !valid ? null : {stripId,x,y};
  }
 }
 return lots;
}

export function rememberNumberedStrips(lots) {
 for (const [lot, positions] of lots) localStorage.setItem(stripStoragePrefix+lot,JSON.stringify(positions));
}

export function localNumberedStrips(lots) {
 const results = new Map();
 for (const lot of lots.map(lotKey)) {
  try {
   const data = JSON.parse(localStorage.getItem(stripStoragePrefix+lot));
   if (data) results.set(lot,data);
  } catch {}
 }
 return results;
}

export function matchUnitStrips(units, lots) {
 const matches = new Map(), seen = new Set();
 for (const unit of units) {
  const lot = lotKey(unit.lot), number = stripNo(unit.sourceUnit);
  const position = lots.get(lot)?.[number];
  if (!position) continue;
  const key = JSON.stringify([lot,number]);
  if (seen.has(key)) matches.delete(key);
  else matches.set(key,position);
  seen.add(key);
 }
 return units.map(unit=>matches.get(JSON.stringify([lotKey(unit.lot),stripNo(unit.sourceUnit)])) || null);
}
