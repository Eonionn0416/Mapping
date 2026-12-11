const AustinSelection = (() => {
 const markSelector = '[data-fan-index], [data-wip-date]';
 const controllers = [];
 function reset() { controllers.length = 0; }
 document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]')) controllers.forEach(clear => clear());
 });

 function connect(scope, host, headers, baseRows, format, matches, extraRows = () => []) {
  const marks = [...scope.querySelectorAll(markSelector)];
  const selected = new Set();
  let rows = [], pickedRows = new Set(), anchor = null, hasExtraRows = false;
  const cancelDrags = [];
  function paint() {
   const rowDriven = pickedRows.size > 0;
   marks.forEach(mark => {
    const active = rowDriven ? [...pickedRows].some(row => matches(mark, row)) : selected.has(mark);
    mark.classList.toggle('selected', active);
    mark.setAttribute('aria-pressed', String(active));
   });
   [...host.querySelectorAll('tbody tr')].forEach((tr, index) => {
    const active = rowDriven ? pickedRows.has(rows[index]) : [...selected].some(mark => matches(mark, rows[index]));
    tr.classList.toggle('selected', active);
    tr.setAttribute('aria-selected', String(active));
   });
  }
  function refresh() {
   const wrap = host.querySelector('.table-wrap');
   const scroll = wrap?.scrollTop || 0;
   const extra = [...selected].flatMap(extraRows);
   hasExtraRows = extra.length > 0;
   const base = baseRows(selected), keys = new Set(base.map(row => JSON.stringify(row)));
   rows = base.concat(extra.filter(row => {
    const key = JSON.stringify(row);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
   }));
   host.innerHTML = table(headers, format(rows));
   host.querySelector('.table-wrap').scrollTop = scroll;
   const grid = host.querySelector('table');
   grid.tabIndex = 0;
   grid.classList.add('austin-linked-table');
   grid.onclick = event => {
    const tr = event.target.closest('tbody tr');
    if (!tr) return;
    const index = tr.sectionRowIndex, row = rows[index];
    const multi = event.ctrlKey || event.metaKey, had = pickedRows.has(row);
    if (!multi) pickedRows.clear();
    if (event.shiftKey && anchor !== null) {
     rows.slice(Math.min(anchor, index), Math.max(anchor, index) + 1).forEach(item => pickedRows.add(item));
    } else {
     if (multi && had) pickedRows.delete(row); else pickedRows.add(row);
     anchor = index;
    }
    selected.clear();
    grid.focus({preventScroll:true});
    paint();
   };
   grid.onkeydown = event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'a') return;
    event.preventDefault();
    selected.clear();
    pickedRows = new Set(rows);
    paint();
   };
   paint();
  }
  function clear() {
   cancelDrags.forEach(cancel => cancel());
   if (!selected.size && !pickedRows.size && !hasExtraRows) return;
   selected.clear();
   pickedRows.clear();
   anchor = null;
   refresh();
  }
  function select(items, multi, toggle) {
   if (!multi) selected.clear();
   pickedRows.clear();
   anchor = null;
   for (const mark of items) {
    if (toggle && selected.has(mark)) selected.delete(mark);
    else selected.add(mark);
   }
   refresh();
   host.querySelector('tr.selected')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  controllers.push(clear);
  for (const mark of marks) {
   const click = event => {
    const multi = event.ctrlKey || event.metaKey;
    select([mark], multi, multi);
   };
   mark.onclick = click;
   mark.onkeydown = event => {
    if (!['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    click(event);
   };
  }
  for (const svg of new Set(marks.map(mark => mark.ownerSVGElement))) {
   let drag;
   const point = event => new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
   svg.onpointerdown = event => {
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return;
    drag = {start:point(event), id:event.pointerId};
   };
   svg.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const end = point(event), start = drag.start;
    if (!drag.rect && Math.hypot(end.x-start.x,end.y-start.y) < 5) return;
    if (!drag.rect) {
     drag.rect = document.createElementNS(svg.namespaceURI, 'rect');
     drag.rect.setAttribute('class','austin-selection-box');
     svg.append(drag.rect);
     svg.setPointerCapture(event.pointerId);
    }
    drag.box = {x:Math.min(start.x,end.x), y:Math.min(start.y,end.y), width:Math.abs(end.x-start.x), height:Math.abs(end.y-start.y)};
    for (const [name,value] of Object.entries(drag.box)) drag.rect.setAttribute(name,value);
   };
   svg.onpointerup = event => {
    if (drag?.id !== event.pointerId) return;
    if (drag.rect) {
     const b = drag.box;
     const hits = marks.filter(mark => {
      if (mark.ownerSVGElement !== svg) return false;
      const p = mark.querySelector('rect,circle').getBBox();
      return p.width && p.height && p.x <= b.x+b.width && p.x+p.width >= b.x && p.y <= b.y+b.height && p.y+p.height >= b.y;
     });
     drag.rect.remove();
     select(hits,true,false);
    }
    drag = null;
   };
   const cancel = () => { drag?.rect?.remove(); drag = null; };
   svg.onpointercancel = svg.onlostpointercapture = cancel;
   cancelDrags.push(cancel);
  }
  refresh();
  return {clear, refresh};
 }
 return {connect, reset};
})();
