export function mtkLotFamily(value) {
 const lot=String(value??'').trim().toUpperCase().replace(/\s+/g,' ');
 const match=lot.match(/^([A-Z0-9]+\.\d+-[A-Z0-9]*\d)(?:[A-Z]| \d{2})?$/);
 return match?.[1]??lot.replace(/\s+/g,'');
}
