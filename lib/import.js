// Reading a Raindrop.io CSV export:
// id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { rows.push([...row, field]); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

export function parseExport(text) {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map((h) => h.trim().toLowerCase());
  if (!names.includes('url')) throw new Error('That is not a bookmark export: there is no "url" column.');
  return rows.filter((row) => row.some(Boolean)).map((row) => {
    const get = (name) => row[names.indexOf(name)]?.trim() ?? '';
    const folder = get('folder');
    return {
      url: get('url'),
      title: get('title'),
      excerpt: get('excerpt'),
      note: [get('note'), get('highlights')].filter(Boolean).join('\n\n'),
      tags: [folder === 'Unsorted' ? '' : folder, get('tags')].join(','),
      created: get('created'),
      favourite: get('favorite') === 'true',
      image: get('cover'),
    };
  });
}
