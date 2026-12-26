(() => {
  const dialog = document.querySelector('#library');
  if (!dialog.showModal) return;
  const slot = document.querySelector('.search-slot');
  const trigger = slot.querySelector('button');
  const input = dialog.querySelector('#article-query');
  const tagInput = dialog.querySelector('#tag-query');
  const clear = dialog.querySelector('.tag-head button');
  const filters = dialog.querySelector('.filters');
  const status = dialog.querySelector('.matches');
  const results = dialog.querySelector('.results');
  const normalize = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-‐–—]/g, ' ');
  const node = (tag, text) => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  let records, tags, loading = false;
  const selected = new Set();
  slot.hidden = false;
  const position = () => trigger.classList.toggle('floating', slot.getBoundingClientRect().bottom <= 0);
  position();
  window.addEventListener('scroll', position, {passive: true});
  window.addEventListener('resize', position);

  function tagButton(label) {
    const key = normalize(label);
    const button = node('button', label);
    button.setAttribute('aria-pressed', selected.has(key));
    button.onclick = () => {
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      renderTags(key);
      render();
    };
    return button;
  }

  function renderTags(focusKey) {
    const query = normalize(tagInput.value.trim());
    clear.hidden = !selected.size;
    clear.textContent = 'Clear tags (' + selected.size + ')';
    filters.replaceChildren();
    let focusTarget, matches = 0;
    for (const key of selected) {
      const button = tagButton(tags.get(key));
      if (key === focusKey) focusTarget = button;
      filters.append(button);
    }
    for (const [key, label] of tags) {
      if (!key.includes(query)) continue;
      matches++;
      if (selected.has(key)) continue;
      const button = tagButton(label);
      if (key === focusKey) focusTarget = button;
      filters.append(button);
    }
    if (!matches) filters.append(node('small', tags.size ? 'No matching tags.' : 'Tags will appear as resources are added.'));
    filters.scrollTop = 0;
    if (focusKey) (focusTarget || tagInput).focus();
  }

  clear.onclick = () => {
    selected.clear();
    tagInput.value = '';
    renderTags();
    render();
    tagInput.focus();
  };

  function render() {
    if (!records) return;
    const query = normalize(input.value.trim());
    const terms = query.split(/\s+/).filter(Boolean);
    results.replaceChildren();
    results.scrollTop = 0;
    const required = [...selected];
    const hits = [];
    for (const item of records) {
      if (!required.every(key => item.keywords.includes(key))) continue;
      let score = 0, page = -1, offset = 0, matches = true;
      for (const term of terms) {
        if (item.titleKey.includes(term)) score += 8;
        else if (item.keywords.some(tag => tag.includes(term))) score += 5;
        else if (item.meta.includes(term)) score += 3;
        else {
          const index = item.text.findIndex(body => body.includes(term));
          if (index < 0) { matches = false; break; }
          if (page < 0) { page = index; offset = item.text[index].indexOf(term); }
          score++;
        }
      }
      if (matches) hits.push({item, page, offset, score});
    }
    hits.sort((a,b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
    status.textContent = hits.length ? hits.length + (hits.length === 1 ? ' result' : ' results')
      : selected.size ? 'No matches. Try removing one or more tags.' : 'No matches. Try fewer words.';
    if (!records.length) {
      status.textContent = 'The collection is in progress. Browse matching sections below.';
      for (const section of document.querySelectorAll('.community')) {
        const title = section.querySelector('h2')?.textContent;
        if (!title || !terms.every(term => normalize(title).includes(term))) continue;
        const link = node('a', title);
        link.href = '#' + section.id;
        link.onclick = () => dialog.close();
        results.append(link);
      }
      if (!results.childElementCount) status.textContent = 'No matching sections. Articles are still being collected.';
    }
    for (const {item, page, offset} of hits) {
      const entry = node('div', '');
      const link = node('a', item.title);
      link.href = item.file ? dialog.dataset.base + item.file + (page >= 0 ? '#page=' + (page + 1) : '') : item.url;
      entry.append(link, node('small', [item.creator, item.year, item.file ? 'Hosted PDF' : item.format, item.file ? '' : 'External', item.access].filter(Boolean).join(' · ')));
      entry.append(node('p', item.summary));
      if (page >= 0) {
        const start = Math.max(0, offset - 65);
        const excerpt = item.pages[page].slice(start, offset + 115);
        entry.append(node('p', (item.file ? 'PDF page ' + (page + 1) + ' · ' : '') +
          (start ? '…' : '') + excerpt + (offset + 115 < item.pages[page].length ? '…' : '')));
      }
      if (item.attribution) entry.append(node('small', item.attribution));
      const chips = node('div', '');
      chips.className = 'tags';
      for (const label of item.tags) chips.append(tagButton(label));
      entry.append(chips);
      results.append(entry);
    }
  }

  trigger.onclick = async () => {
    dialog.showModal();
    input.focus();
    if (records || loading) return;
    loading = true;
    status.textContent = 'Loading resources…';
    try {
      const response = await fetch(dialog.dataset.catalog, {referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error();
      const data = await response.json();
      tags = new Map();
      records = Object.values(data).map(item => {
        for (const label of item.tags) tags.set(normalize(label), label);
        return {...item, titleKey: normalize(item.title), keywords: item.tags.map(normalize),
          meta: normalize([item.creator,item.year,item.summary,item.format].join(' ')),
          text: (item.pages || []).map(normalize)};
      });
      tags = new Map([...tags].sort(([a], [b]) => a.localeCompare(b)));
      tagInput.disabled = !tags.size;
      renderTags();
      render();
    } catch {
      status.textContent = 'Could not load the library. Close search and reopen to retry.';
    } finally { loading = false; }
  };
  input.addEventListener('input', render);
  tagInput.addEventListener('input', () => renderTags());
})();
