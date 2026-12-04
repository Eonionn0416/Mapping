export function mtkLotFamily(value) {
 const lot=String(value??'').trim().toUpperCase().replace(/\s+/g,' ');
 const match=lot.match(/^([A-Z0-9]+\.\d+-[A-Z0-9]*\d)(?:[A-Z]| \d{2})?$/);
 return match?.[1]??lot.replace(/\s+/g,'');
}
// Compare the same MTK branch at different production stages without joining sibling splits.
export function mtkLotsMatch(left,right) {
 const normalize=value=>String(value??'').trim().toUpperCase().replace(/\s+/g,'').replace(/_[A-Z][A-Z0-9]*$/,'');
 const a=normalize(left),b=normalize(right);
 if(!a||!b)return false;
 if(a===b)return true;
 const split=/^([A-Z0-9]+(?:\.\d+)?)-([1-9](?:[A-Z]\d)*[A-Z]?)$/;
 const from=split.exec(a),to=split.exec(b);
 if(!from&&!to)return false;
 if(!from)return a===to[1];
 if(!to)return b===from[1];
 return from[1]===to[1]&&(from[2].startsWith(to[2])||to[2].startsWith(from[2]));
}
