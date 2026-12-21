/**
 * PT 种子悬浮窗：在种子列表/详情页注入「下载到Pocket Evo」按钮。
 * 自包含、无 import（作为经典 content script 运行，兼容性最好）。
 * - 单种子页面：直接抓取并推送。
 * - 多种子页面（如 PTP 多版本详情页或站点列表页）：弹出悬浮选择面板，支持勾选指定版本或一键批量下载当前页全部种子。
 */
(() => {
  const SETTING_KEY = 'pocketEvo.floatButton';
  const DOWNLOADER_STORAGE_KEY = 'pocketEvo.downloaders';
  const THEME_KEY = 'pocketEvo.theme';
  const BUTTON_LABEL = '下载到 ReelEvo';
  let currentThemePref: 'light' | 'dark' | 'system' = 'system';

  function getFloatPalette() {
    const isLight = currentThemePref === 'light'
      || (currentThemePref === 'system' && typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-color-scheme: dark)').matches);
    return isLight
      ? {
          panelBg: '#ffffff',
          panelText: '#18181b',
          labelText: '#3f3f46',
          mutedText: '#71717a',
          border: 'rgba(24,24,27,.12)',
          inputBg: '#f4f4f5',
          rowBg: '#f8f9fa',
          footerBg: '#f4f4f5',
          btnBg: '#e4e4e7',
          btnText: '#18181b',
          hintBg: 'rgba(228,91,79,.08)',
          hintText: '#c24136',
          hintBorder: 'rgba(228,91,79,.28)',
          shadow: '0 14px 38px rgba(0,0,0,.16)',
          toastBg: '#ffffff',
          toastText: '#18181b',
          toastBorder: 'rgba(24,24,27,.12)',
          colorScheme: 'light',
        }
      : {
          panelBg: '#16181f',
          panelText: '#f3f4f6',
          labelText: '#d1d5db',
          mutedText: '#9ca3af',
          border: 'rgba(255,255,255,.14)',
          inputBg: '#222530',
          rowBg: 'rgba(255,255,255,.03)',
          footerBg: 'rgba(0,0,0,.18)',
          btnBg: 'rgba(255,255,255,.08)',
          btnText: '#e5e7eb',
          hintBg: 'rgba(228,91,79,.12)',
          hintText: '#fca5a5',
          hintBorder: 'rgba(228,91,79,.28)',
          shadow: '0 14px 38px rgba(0,0,0,.45)',
          toastBg: '#111827',
          toastText: '#ffffff',
          toastBorder: 'rgba(255,255,255,.12)',
          colorScheme: 'dark',
        };
  }
  const LINK_HINT = /\.torrent(\?|$)|download\.php|down\.php|dl\.php|get_torrent|attachment\.php|\/torrents\/download\/\d+|\/torrents\/\d+\/download|\/download\/\d+|\/download\/[^/?#]+\.\d+|\/download\?|action=download(&|$)|\/dl\/\d+\/\d+/i;
  const SKIP_HINT = /torrentrss\.php|\/rss(\/|\?|$)|subtitles\.php|action=upload|[?&]use_?token=1(&|$)|\/dl\/\d+\/zip\/|\/nfo\/download\//i;
  const SKIP_ANCHOR_TEXT = /^(download a \.zip file|renamed as \.txt file)$/i;

  interface DetectedTorrent {
    url: string;
    label: string;
    size: string;
  }

  interface GrabbedTorrent {
    base64: string;
    filename: string;
    url: string;
  }

  function cleanText(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim();
  }

  function canonicalTorrentKey(resolved: string): string {
    try {
      const parsed = new URL(resolved);
      const downMatch = /\/down\.php\/(\d+)\//i.exec(parsed.pathname);
      if (downMatch?.[1]) {
        return `/down.php/${downMatch[1]}`;
      }
      let id = parsed.searchParams.get('id') || parsed.searchParams.get('tid');
      if (!id) {
        const downhash = parsed.searchParams.get('downhash');
        if (downhash) {
          for (const seg of downhash.split('.')) {
            if (!seg || seg.length < 8) continue;
            try {
              const b64 = seg.replace(/-/g, '+').replace(/_/g, '/');
              const decoded = JSON.parse(atob(b64)) as { id?: string | number };
              if (decoded?.id != null) {
                id = String(decoded.id);
                break;
              }
            } catch {
              /* not the id payload segment */
            }
          }
        }
      }
      if (id && /download\.php|torrents\.php/i.test(parsed.pathname)) {
        return `${parsed.pathname}?id=${id}`;
      }
      const hash = parsed.searchParams.get('hash');
      if (hash && /download\.php/i.test(parsed.pathname)) {
        return `${parsed.pathname}?hash=${hash}`;
      }
      return resolved;
    } catch {
      return resolved;
    }
  }

  function extractBtnMeta(row: Element, anchor: HTMLAnchorElement): string {
    const seriesLinks = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href*="series.php"]'));
    let seriesText = '';
    for (const el of seriesLinks) {
      seriesText = cleanText(el.textContent) || cleanText(el.querySelector('img')?.getAttribute('title'));
      if (seriesText) break;
    }

    const epLinks = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href*="torrents.php?id="]'));
    const torrentIdLink = row.querySelector<HTMLAnchorElement>('a[href*="torrentid="]');
    const specText = cleanText(torrentIdLink?.textContent);

    if (seriesText && epLinks.length > 0) {
      const epText = cleanText(epLinks[0]!.textContent);
      const tdText = cleanText(anchor.closest('td')?.textContent);
      const bracketMatch = /\[[^\[\]]+\]/.exec(tdText);
      const base = epText ? `${seriesText} - ${epText}` : seriesText;
      return bracketMatch ? `${base} · ${bracketMatch[0]}` : base;
    }

    // BTN 详情页（group_torrent）：季/集在当前 tr 或上方 rowspan 所属 tr 的 td.group a / a.episode / a.season 中
    let episodeText = cleanText(row.querySelector('td.group a, a.episode, a.season')?.textContent);
    if (!episodeText && row.classList.contains('group_torrent')) {
      let prev = row.previousElementSibling;
      for (let i = 0; i < 20 && prev; i += 1) {
        if (!prev.classList.contains('group_torrent')) break;
        const ep = cleanText(prev.querySelector('td.group a, a.episode, a.season')?.textContent);
        if (ep) {
          episodeText = ep;
          break;
        }
        prev = prev.previousElementSibling;
      }
    }
    if (episodeText && specText) {
      return `${episodeText} · ${specText}`;
    }
    return '';
  }

  function extractNexusSubtitle(cell: Element | null | undefined, mainTitle: string): string {
    if (!cell) return '';
    const clone = cell.cloneNode(true) as Element;
    for (const sel of [
      'a[href*="details.php"]',
      'a[href*="detail.php"]',
      'a[href*="download.php"]',
      'img',
      'script',
      'style',
      '[class*="tag"]',
      '[class*="badge"]',
      '[class*="pro_"]',
      'span[style*="background"]',
    ]) {
      for (const el of Array.from(clone.querySelectorAll(sel))) el.remove();
    }
    for (const el of Array.from(clone.querySelectorAll('span, font, div, b'))) {
      if (/剩余时间|限\s*时|免费|2x|50%|30%/i.test(cleanText(el.textContent)) && cleanText(el.textContent).length < 28) {
        el.remove();
      }
    }
    const htmlParts = clone.innerHTML.split(/<br\s*\/?>/i);
    const lastPart = htmlParts.length > 1 ? htmlParts[htmlParts.length - 1]! : clone.innerHTML;
    const tmp = document.createElement('div');
    tmp.innerHTML = lastPart;
    const sub = cleanText(tmp.textContent)
      .replace(/^[\s\-|·/]+/, '')
      .replace(/剩余时间[：:]\s*\S+/g, '')
      .trim();
    if (!sub || sub.length < 2 || sub === mainTitle || mainTitle.includes(sub)) return '';
    return sub;
  }

  function findGazelleGroupTitle(row: Element): string {
    const isGroupedRow = row.classList.contains('group_torrent')
      || row.classList.contains('TableTorrent-rowTitle')
      || Array.from(row.classList).some((c) => c.startsWith('groupid_'));
    if (!isGroupedRow) return '';
    let prev = row.previousElementSibling;
    for (let i = 0; i < 40 && prev; i += 1) {
      const isHeader = prev.classList.contains('group')
        || prev.classList.contains('TableGroup-row')
        || prev.classList.contains('TableTorrent-rowHeader')
        || prev.classList.contains('TableTorrent-rowMovieInfo')
        || Boolean(prev.querySelector('.group_info, .TableGroup-title, td.cats_col'));
      if (isHeader) {
        const titleLink = prev.querySelector<HTMLAnchorElement>(
          'a[href*="torrents.php?id="]:not([href*="torrentid="]), a[href*="/torrents/"]:not([href*="/download"]), .TableGroup-title a',
        );
        const artistLink = prev.querySelector<HTMLAnchorElement>('a[href*="artist.php"]');
        const groupName = cleanText(titleLink?.textContent);
        const artistName = cleanText(artistLink?.textContent);
        const yearMatch = /\[\s*((?:19|20)\d{2})\s*\]/.exec(cleanText(prev.textContent));
        if (groupName) {
          const withArtist = artistName && !groupName.includes(artistName) ? `${artistName} - ${groupName}` : groupName;
          return yearMatch?.[1] && !withArtist.includes(yearMatch[1]) ? `${withArtist} [${yearMatch[1]}]` : withArtist;
        }
        break;
      }
      prev = prev.previousElementSibling;
    }
    return '';
  }

  function extractTorrentMeta(anchor: Element, resolvedUrl: string): DetectedTorrent {
    const torrentNameTable = anchor.closest('table.torrentname');
    let row = torrentNameTable
      ?? anchor.closest('tr, .tt-r, .torrent-row, .torrentrow, [class*="torrent_row"], [class*="torrent-item"], li');
    if (!row) {
      let cur = anchor.parentElement;
      for (let i = 0; i < 5 && cur && cur !== document.body; i += 1) {
        if (cur.querySelector('a[href*="details.php"], a[href*="detail.php"]')) {
          row = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    const sizeRow = torrentNameTable
      ? (torrentNameTable.parentElement?.closest('tr') ?? torrentNameTable)
      : row;
    const releaseName = cleanText(row?.getAttribute('data-releasename'));
    const infoLink = cleanText(row?.querySelector('.torrent-info-link')?.textContent);
    const gpwTitle = cleanText(row?.querySelector('.TorrentTitle')?.textContent);
    const btnTitle = row && anchor instanceof HTMLAnchorElement ? extractBtnMeta(row, anchor) : '';

    let title = '';
    if (releaseName) {
      title = infoLink ? `${releaseName} · ${infoLink}` : releaseName;
    } else if (gpwTitle) {
      const cleanGpw = gpwTitle.replace(/\s*\/\s*(?:Freeleech!?|Neutral Leech!?|-\d+%|免费)\s*$/i, '').trim();
      const groupTitle = row ? findGazelleGroupTitle(row) : '';
      title = groupTitle && !cleanGpw.includes(groupTitle) ? `${groupTitle} · ${cleanGpw}` : cleanGpw;
    } else if (btnTitle) {
      title = btnTitle;
    } else {
      const SKIP_TEXT = /^(dl|fl|rp|ed|pl|js|p|s|t|download|下载|report|view series|view torrent|view auto torrent|random|permalien|permalink|télécharger|jeton freeleech|signaler)$/i;
      const cell = anchor.closest('td');
      if (cell && (!row || row.contains(cell))) {
        const gazelleSpecs = Array.from(cell.querySelectorAll<HTMLAnchorElement>('a[href="#"], a:not([href]), a[onclick*="toggle"], a[onclick*="gtoggle"]'));
        for (const el of gazelleSpecs) {
          const text = cleanText(el.textContent);
          if (text && text.length > 2 && !SKIP_TEXT.test(text)) {
            title = text;
            break;
          }
        }
      }
      if (!title && row) {
        const ttlEl = row.querySelector<HTMLAnchorElement>('a.ttl');
        const candidates = [
          ...(ttlEl ? [ttlEl] : []),
          ...Array.from(row.querySelectorAll<HTMLAnchorElement>(
            'a.ttl, a[href*="details.php"], a[href*="detail.php"], a[href*="torrent-details"], a[href*="/torrents/"]:not([href*="/download"]), a[href*="/torrent/"], a[href*="/t/"], a[href*="torrentid="], a[href*="torrents.php?id="], a.torrent-name, a.torrent_name, a.torrent-listings-name',
          )).filter((el) => el !== ttlEl && !(el.getAttribute('tabindex') === '-1' && el.querySelector('img'))),
        ];
        for (const el of candidates) {
          const titleAttr = cleanText(el.getAttribute('title'));
          const innerText = cleanText(el.textContent);
          const preferTitleAttr = Boolean(titleAttr)
            && !SKIP_TEXT.test(titleAttr)
            && (!innerText || /\.\.\.$|…$/.test(innerText))
            && !/(?:FL|freeleech|ratio|download|收藏|置顶|free|2x)/i.test(titleAttr);
          const text = (preferTitleAttr ? titleAttr : innerText) || (titleAttr && !SKIP_TEXT.test(titleAttr) ? titleAttr : '');
          if (text && text.length > 2 && !SKIP_TEXT.test(text)) {
            title = text.replace(/\s*\/\s*(?:Freeleech!?|Neutral Leech!?|-\d+%)\s*$/i, '').trim();
            const subContainer = torrentNameTable ? el.closest('td') : (el.closest('td') ?? el.parentElement);
            if (subContainer && !el.classList.contains('ttl') && (torrentNameTable || /details\.php/i.test(el.getAttribute('href') ?? ''))) {
              let sub = extractNexusSubtitle(subContainer, title);
              if (sub) {
                sub = sub
                  .replace(/\s*(?:豆\s*\d+(?:\.\d+)?|IMDb\s*\d+(?:\.\d+)?|评分[:：]?\s*\d+).*$/i, '')
                  .replace(/\s+(?:N\/A|暂无|未知|匿名)(?:\s+(?:N\/A|暂无|未知|匿名))*\s*$/i, '')
                  .trim();
                if (sub) title = `${title} · ${sub}`;
              }
            }
            break;
          }
        }
      }
      if (title && row) {
        const groupTitle = findGazelleGroupTitle(row);
        if (groupTitle && !title.includes(groupTitle)) {
          title = `${groupTitle} · ${title}`;
        }
      }
    }

    if (!title) {
      try {
        const paramName = cleanText(new URL(resolvedUrl).searchParams.get('name'));
        if (paramName && paramName.length > 2) title = paramName;
      } catch {
        /* ignore */
      }
    }

    if (!title) {
      const fallback = cleanText(anchor.getAttribute('title')) || cleanText(anchor.textContent);
      if (fallback && !/^(dl|fl|rp|ed|pl|p|s|t|download|下载|download torrent)$/i.test(fallback)) {
        title = fallback;
      } else {
        title = resolvedUrl.split('?')[0]!.split('/').pop() || resolvedUrl;
      }
    }

    let size = '';
    if (sizeRow) {
      const rowText = cleanText(sizeRow.textContent);
      const sizeMatch = /\b\d+(?:\.\d+)?\s*(?:TiB|GiB|MiB|KiB|TB|GB|MB|KB)\b/i.exec(rowText);
      if (sizeMatch) size = sizeMatch[0];
    }

    return { url: resolvedUrl, label: title, size };
  }

  function singleTorrentDetailId(): { isDetail: boolean; id: string | null } {
    const path = location.pathname;
    const params = new URLSearchParams(location.search);
    if (/\/details\.php$/i.test(path) || /\/torrent-details\.php$/i.test(path) || /\/torrent\.php$/i.test(path)) {
      return { isDetail: true, id: params.get('id') || params.get('tid') };
    }
    const bibOrUnit3d = /^\/torrents?\/(\d+)(?:\/|$)/i.exec(path);
    if (bibOrUnit3d?.[1]) return { isDetail: true, id: bibOrUnit3d[1] };
    const bhd = /^\/torrents\/[^/]+\.(\d+)\/?$/i.exec(path);
    if (bhd?.[1]) return { isDetail: true, id: bhd[1] };
    const ipt = /^\/t\/(\d+)(?:\/|$)/i.exec(path);
    if (ipt?.[1]) return { isDetail: true, id: ipt[1] };
    const iptPrimary = document.querySelector<HTMLAnchorElement>('.dBox a[href*="download.php/"]');
    if (iptPrimary) {
      const m = /download\.php\/(\d+)\//i.exec(iptPrimary.getAttribute('href') ?? '');
      return { isDetail: true, id: m?.[1] ?? null };
    }
    return { isDetail: false, id: null };
  }

  function findTorrents(): DetectedTorrent[] {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'));
    const seen = new Set<string>();
    const list: DetectedTorrent[] = [];
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      if (!href || href.startsWith('#') || href.startsWith('javascript:') || !LINK_HINT.test(href)) continue;
      if (SKIP_ANCHOR_TEXT.test(cleanText(anchor.textContent))) continue;
      try {
        const resolved = new URL(href, location.href).toString();
        const key = canonicalTorrentKey(resolved);
        if (SKIP_HINT.test(resolved) || seen.has(key)) continue;
        seen.add(key);
        list.push(extractTorrentMeta(anchor, resolved));
      } catch {
        /* skip invalid URL */
      }
    }
    for (const form of Array.from(document.querySelectorAll<HTMLFormElement>('form[action]'))) {
      const action = form.getAttribute('action') ?? '';
      if (!action || !LINK_HINT.test(action)) continue;
      try {
        const resolved = new URL(action, location.href).toString();
        const key = canonicalTorrentKey(resolved);
        if (SKIP_HINT.test(resolved) || seen.has(key)) continue;
        seen.add(key);
        const method = (form.getAttribute('method') ?? 'GET').toUpperCase();
        const targetUrl = method === 'POST' ? `pocketevo-post:${resolved}` : resolved;
        list.push(extractTorrentMeta(form, targetUrl));
      } catch {
        /* skip */
      }
    }
    if (list.length === 0) {
      const host = location.hostname.toLowerCase();
      const path = location.pathname;
      if (/(?:^|\.)passthepopcorn\.me$/i.test(host)) {
        const seenIds = new Set<string>();
        for (const script of Array.from(document.scripts)) {
          const text = script.textContent ?? '';
          if (!text.includes('TorrentId')) continue;
          const pageDataMatch = /var\s+PageData\s*=\s*(\{[\s\S]*?\});\s*(?:\n|$)/.exec(text);
          if (pageDataMatch?.[1]) {
            try {
              const pageData = JSON.parse(pageDataMatch[1]) as {
                Movies?: Array<{
                  Title?: string;
                  Year?: string | number;
                  GroupingQualities?: Array<{
                    Torrents?: Array<{ TorrentId?: number | string; ReleaseName?: string; Size?: string }>;
                  }>;
                }>;
              };
              for (const movie of pageData.Movies ?? []) {
                const movieTitle = cleanText(movie.Title) + (movie.Year ? ` (${movie.Year})` : '');
                for (const gq of movie.GroupingQualities ?? []) {
                  for (const t of gq.Torrents ?? []) {
                    const id = t.TorrentId != null ? String(t.TorrentId) : '';
                    if (!id || seenIds.has(id)) continue;
                    seenIds.add(id);
                    list.push({
                      url: `${location.origin}/torrents.php?action=download&id=${id}`,
                      label: cleanText(t.ReleaseName) || movieTitle || `Torrent #${id}`,
                      size: cleanText(t.Size) || '',
                    });
                  }
                }
              }
            } catch {
              /* fallback to regex */
            }
          }
          if (list.length > 0) continue;
          const chunks = text.split(/"GroupName"\s*:\s*"/);
          for (let i = 1; i < chunks.length; i += 1) {
            const chunk = chunks[i]!;
            const endQuote = chunk.indexOf('"');
            const groupName = endQuote > 0 ? chunk.slice(0, endQuote) : '';
            for (const m of chunk.matchAll(/"TorrentId"\s*:\s*(\d+)/g)) {
              const id = m[1];
              if (!id || seenIds.has(id)) continue;
              seenIds.add(id);
              list.push({
                url: `${location.origin}/torrents.php?action=download&id=${id}`,
                label: groupName || `Torrent #${id}`,
                size: '',
              });
            }
          }
        }
        if (list.length > 0) return list;
      }
      const collectSpaRows = (
        selector: string,
        idRegex: RegExp,
        makeUrl: (id: string) => string,
        skipId?: RegExp,
      ): DetectedTorrent[] => {
        const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>(selector));
        const byId = new Map<string, DetectedTorrent>();
        for (const a of anchors) {
          const m = idRegex.exec(a.getAttribute('href') ?? '');
          const id = m?.[1];
          if (!id || (skipId && skipId.test(id))) continue;
          const row = a.closest('tr, .ant-table-row, .ant-list-item, [class*="torrent"], [class*="card"], li');
          const rawLabel = cleanText(a.getAttribute('title')) || cleanText(a.textContent);
          const rowTitle = row
            ? cleanText(row.querySelector('h1, h2, h3, h4, .title, [class*="title"], [class*="name"]')?.textContent)
            : '';
          const label = (rawLabel && rawLabel.length > 2 ? rawLabel : '') || rowTitle || `种子 #${id}`;
          const sizeMatch = row ? /\b\d+(?:\.\d+)?\s*(?:TiB|GiB|MiB|KiB|TB|GB|MB|KB)\b/i.exec(cleanText(row.textContent)) : null;
          const existing = byId.get(id);
          if (!existing) {
            byId.set(id, { url: makeUrl(id), label, size: sizeMatch?.[0] ?? '' });
          } else {
            if (existing.label.startsWith('种子 #') && !label.startsWith('种子 #')) existing.label = label;
            if (!existing.size && sizeMatch?.[0]) existing.size = sizeMatch[0];
          }
        }
        return [...byId.values()];
      };

      if (/(?:^|\.)m-team\.(?:cc|io)$/i.test(host)) {
        const detailMatch = /^\/detail\/(\d+)/i.exec(path);
        if (detailMatch?.[1]) {
          const heading = cleanText(document.querySelector('h1, h2, .ant-typography')?.textContent) || document.title;
          return [{ url: `pocketevo-mteam://${detailMatch[1]}`, label: heading, size: '' }];
        }
        const mteamAnchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/detail/"]'));
        const byId = new Map<string, DetectedTorrent>();
        for (const a of mteamAnchors) {
          if (a.closest('header, nav, .ant-layout-header, .ant-layout-sider')) continue;
          const torrentRow = a.closest('tr, .ant-table-row, .ant-list-item');
          if (!torrentRow) continue;
          const m = /\/detail\/(\d+)/i.exec(a.getAttribute('href') ?? '');
          const id = m?.[1];
          if (!id) continue;
          const clone = a.cloneNode(true) as Element;
          for (const bad of Array.from(clone.querySelectorAll('.ant-tag, [class*="tag"], [class*="badge"], [class*="promo"], [class*="free"], [class*="user"]'))) {
            bad.remove();
          }
          const mainText = cleanText(clone.querySelector('strong, b')?.textContent) || cleanText(clone.textContent);
          const cell = a.closest('td, .ant-list-item, [class*="item"]');
          let subtitle = '';
          if (cell) {
            const subCandidates = Array.from(cell.querySelectorAll<HTMLElement>('div, span, p'))
              .filter((el) => !el.contains(a) && !a.contains(el) && !el.closest('.ant-tag, [class*="tag"], [class*="promo"], [class*="user"], [class*="author"], [class*="uploader"]') && !el.querySelector('a[href*="/user"], a[href*="userid"]'));
            for (const subEl of subCandidates) {
              const st = cleanText(subEl.textContent);
              if (
                st && st.length > 2 && st !== mainText && !mainText.includes(st)
                && !/^(free|2x|50%|30%|hot|new|置顶)$/i.test(st)
                && !/退出|logout/i.test(st)
                && /[\s\u4e00-\u9fff]/.test(st)
              ) {
                subtitle = st;
                break;
              }
            }
          }
          const label = mainText ? (subtitle ? `${mainText} · ${subtitle}` : mainText) : `种子 #${id}`;
          const row = a.closest('tr, .ant-table-row, .ant-list-item, li');
          const sizeMatch = row ? /\b\d+(?:\.\d+)?\s*(?:TiB|GiB|MiB|KiB|TB|GB|MB|KB)\b/i.exec(cleanText(row.textContent)) : null;
          const existing = byId.get(id);
          if (!existing) {
            byId.set(id, { url: `pocketevo-mteam://${id}`, label, size: sizeMatch?.[0] ?? '' });
          } else {
            if (existing.label.startsWith('种子 #') && !label.startsWith('种子 #')) existing.label = label;
            if (!existing.size && sizeMatch?.[0]) existing.size = sizeMatch[0];
          }
        }
        return [...byId.values()];
      }
      if (/(?:^|\.)sunnypt\.top$/i.test(host)) {
        const detailMatch = /^\/torrents?\/([a-zA-Z0-9_-]+)/i.exec(path);
        if (detailMatch?.[1] && !/^(page|upload|reseed|seed|popular|top|browse|search)$/i.test(detailMatch[1])) {
          const heading = cleanText(document.querySelector('h1, h2, h3, [class*="title"]')?.textContent) || document.title;
          return [{ url: `pocketevo-sunnypt://${detailMatch[1]}`, label: heading, size: '' }];
        }
        return collectSpaRows(
          'a[href*="/torrents/"], a[href*="/torrent/"]',
          /\/torrents?\/([a-zA-Z0-9_-]+)/i,
          (id) => `pocketevo-sunnypt://${id}`,
          /^(page|upload|reseed|seed|popular|top|browse|search)$/i,
        );
      }
      if (/(?:^|\.)zhuque\.in$/i.test(host) || /^\/torrent\/info\/\d+/i.test(path)) {
        const detailMatch = /^\/torrent\/info\/(\d+)/i.exec(path);
        if (detailMatch?.[1]) {
          const heading = cleanText(document.querySelector('h1, h2, .ant-card-head-title')?.textContent) || document.title;
          return [{ url: `${location.origin}/api/torrent/download/${detailMatch[1]}`, label: heading, size: '' }];
        }
        return collectSpaRows('a[href*="/torrent/info/"]', /\/torrent\/info\/(\d+)/i, (id) => `${location.origin}/api/torrent/download/${id}`);
      }
    }
    if (list.length > 1) {
      const detail = singleTorrentDetailId();
      if (detail.isDetail) {
        if (detail.id) {
          const escaped = detail.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const idPattern = new RegExp(`(?:[?&](?:id|tid)=|\\/|\\.)${escaped}(?:[/?&#.]|$)`, 'i');
          const matched = list.find((item) => idPattern.test(item.url));
          if (matched) return [matched];
        }
        return [list[0]!];
      }
    }
    return list;
  }

  function parseFilename(url: string, disposition: string | null): string {
    if (disposition) {
      const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/i.exec(disposition);
      if (utf8Match?.[1]) {
        try {
          const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
          if (decoded) return decoded.toLowerCase().endsWith('.torrent') ? decoded : `${decoded}.torrent`;
        } catch {
          /* ignore */
        }
      }
      const plainMatch = /filename\s*=\s*"?([^";\r\n]+)"?/i.exec(disposition);
      if (plainMatch?.[1]) {
        const name = plainMatch[1].trim();
        if (name) return name.toLowerCase().endsWith('.torrent') ? name : `${name}.torrent`;
      }
    }
    const raw = url.split('?')[0]!.split('/').pop() || 'torrent';
    return raw.toLowerCase().endsWith('.torrent') ? raw : `${raw}.torrent`;
  }

  function bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function toast(message: string): void {
    const p = getFloatPalette();
    const existing = document.getElementById('pocket-evo-float-toast');
    if (existing) existing.remove();
    const node = document.createElement('div');
    node.id = 'pocket-evo-float-toast';
    node.textContent = message;
    node.style.cssText = `position:fixed;left:50%;bottom:80px;transform:translateX(-50%);z-index:2147483647;background:${p.toastBg};color:${p.toastText};border:1px solid ${p.toastBorder};padding:8px 14px;border-radius:8px;font:13px/1.4 -apple-system,sans-serif;box-shadow:${p.shadow}`;
    document.body.appendChild(node);
    window.setTimeout(() => node.remove(), 2600);
  }

  let batchRunning = false;
  let batchAbortRequested = false;

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  async function grabOne(url: string): Promise<{ ok: true; item: GrabbedTorrent } | { ok: false; error: string; rateLimited?: boolean }> {
    const spaMatch = /^pocketevo-(mteam|sunnypt):\/\/([a-zA-Z0-9_-]+)$/i.exec(url);
    if (spaMatch?.[1] && spaMatch[2]) {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'pocket-evo-spa-grab', kind: spaMatch[1]!.toLowerCase(), host: location.host, id: spaMatch[2] },
          (res?: { ok?: boolean; base64?: string; filename?: string; error?: string; rateLimited?: boolean }) => {
            const err = chrome.runtime.lastError;
            if (err) {
              resolve({ ok: false, error: err.message || '扩展通信失败' });
              return;
            }
            if (res?.ok && res.base64) {
              resolve({ ok: true, item: { base64: res.base64, filename: res.filename || `${spaMatch[2]}.torrent`, url } });
              return;
            }
            resolve({ ok: false, error: res?.error || '抓取失败', rateLimited: res?.rateLimited });
          },
        );
      });
    }
    const isPost = url.startsWith('pocketevo-post:');
    const targetUrl = isPost ? url.slice('pocketevo-post:'.length) : url;
    try {
      const response = await fetch(targetUrl, { method: isPost ? 'POST' : 'GET', credentials: 'include' });
      if (!response.ok) {
        const rateLimited = response.status === 429 || response.status === 503 || response.status === 403;
        return { ok: false, error: `HTTP ${response.status}`, rateLimited };
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (/text\/html/i.test(contentType)) {
        return { ok: false, error: '返回了网页而非种子文件', rateLimited: true };
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 10 || bytes[0] !== 0x64) {
        return { ok: false, error: '响应内容不是有效的 .torrent 文件' };
      }
      const base64 = bytesToBase64(bytes);
      const filename = parseFilename(url, response.headers.get('content-disposition'));
      return { ok: true, item: { base64, filename, url } };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '网络请求失败' };
    }
  }

  async function grabMany(
    urls: string[],
    onProgress: (done: number, total: number) => void,
  ): Promise<{ items: GrabbedTorrent[]; failedCount: number; firstError: string | null; abortedReason: 'user' | 'rate-limit' | null }> {
    const items: GrabbedTorrent[] = [];
    let failedCount = 0;
    let firstError: string | null = null;
    let consecutiveRateLimit = 0;
    let abortedReason: 'user' | 'rate-limit' | null = null;
    const baseDelay = urls.length > 10 ? 650 : 350;

    for (let i = 0; i < urls.length; i += 1) {
      if (batchAbortRequested) {
        abortedReason = 'user';
        break;
      }
      const url = urls[i]!;
      let result = await grabOne(url);
      if (!result.ok && result.rateLimited && !batchAbortRequested) {
        await sleep(3500);
        if (!batchAbortRequested) result = await grabOne(url);
      }

      if (result.ok) {
        items.push(result.item);
        consecutiveRateLimit = 0;
      } else {
        failedCount += 1;
        if (!firstError) firstError = result.error;
        if (result.rateLimited) {
          consecutiveRateLimit += 1;
          if (consecutiveRateLimit >= 2) {
            abortedReason = 'rate-limit';
            onProgress(i + 1, urls.length);
            break;
          }
        } else {
          consecutiveRateLimit = 0;
        }
      }
      onProgress(i + 1, urls.length);
      if (i + 1 < urls.length && !batchAbortRequested) {
        const jitter = Math.floor(Math.random() * 150);
        await sleep(baseDelay + jitter);
      }
    }
    return { items, failedCount, firstError, abortedReason };
  }

  interface FloatServer {
    id: string;
    kind: string;
    name: string;
    url: string;
    isDefault?: boolean;
    defaultDirectory?: string;
    directories?: Array<{ name: string; path: string }>;
  }

  async function loadFloatServers(): Promise<FloatServer[]> {
    try {
      const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
      const raw = stored[DOWNLOADER_STORAGE_KEY];
      let parsed: unknown = raw;
      if (typeof raw === 'string' && raw.trim()) {
        parsed = JSON.parse(raw);
      }
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((s): s is FloatServer => Boolean(s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.url === 'string'));
    } catch {
      return [];
    }
  }

  function resolveFloatTarget(servers: FloatServer[]):
    | { kind: 'no-server' }
    | { kind: 'auto'; server: FloatServer; directory: string }
    | { kind: 'need-selection'; reason: string; serverId: string; directory: string } {
    if (servers.length === 0) return { kind: 'no-server' };
    const defaults = servers.filter((s) => s.isDefault);
    const server = servers.length === 1 ? servers[0]! : defaults.length === 1 ? defaults[0]! : undefined;
    if (!server) {
      return {
        kind: 'need-selection',
        reason: '检测到多个下载器且未设置默认下载器，请选择目标下载器与目录',
        serverId: servers[0]!.id,
        directory: servers[0]!.defaultDirectory?.trim() ?? '',
      };
    }
    const defDir = server.defaultDirectory?.trim() ?? '';
    const dirs = (server.directories ?? []).filter((d) => d.path?.trim());
    if (!defDir && dirs.length > 1) {
      return {
        kind: 'need-selection',
        reason: '当前下载器有多个下载目录且未设置默认目录，请选择保存目录',
        serverId: server.id,
        directory: '',
      };
    }
    return { kind: 'auto', server, directory: defDir || dirs[0]?.path?.trim() || '' };
  }

  function closeConfigModal(): void {
    document.getElementById('pocket-evo-float-config')?.remove();
  }

  function openConfigModal(
    urls: string[],
    servers: FloatServer[],
    initialServerId: string,
    reason: string,
    button: HTMLButtonElement,
  ): void {
    closeConfigModal();
    const p = getFloatPalette();
    const panel = document.createElement('div');
    panel.id = 'pocket-evo-float-config';
    panel.style.cssText = `position:fixed;right:20px;bottom:66px;z-index:2147483647;width:min(380px,calc(100vw - 32px));display:flex;flex-direction:column;gap:12px;padding:14px;background:${p.panelBg};color:${p.panelText};color-scheme:${p.colorScheme};border:1px solid ${p.border};border-radius:14px;box-shadow:${p.shadow};font:13px/1.45 -apple-system,PingFang SC,sans-serif`;

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;font-weight:600';
    const title = document.createElement('span');
    title.textContent = `下载到 ReelEvo（${urls.length} 个种子）`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = `border:0;background:transparent;color:${p.mutedText};font-size:18px;line-height:1;cursor:pointer;padding:2px 6px`;
    closeBtn.addEventListener('click', closeConfigModal);
    header.append(title, closeBtn);

    const hint = document.createElement('div');
    hint.textContent = reason;
    hint.style.cssText = `font-size:12px;color:${p.hintText};background:${p.hintBg};border:1px solid ${p.hintBorder};padding:7px 10px;border-radius:8px`;

    const serverLabel = document.createElement('label');
    serverLabel.style.cssText = `display:flex;flex-direction:column;gap:4px;font-size:12px;color:${p.labelText}`;
    serverLabel.textContent = '目标下载器';
    const serverSelect = document.createElement('select');
    serverSelect.style.cssText = `padding:7px 10px;border-radius:8px;border:1px solid ${p.border};background:${p.inputBg};color:${p.panelText};font-size:13px;outline:none`;
    for (const s of servers) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.name} (${s.kind})${s.isDefault ? ' · 默认' : ''}`;
      if (s.id === initialServerId) opt.selected = true;
      serverSelect.appendChild(opt);
    }
    serverLabel.appendChild(serverSelect);

    const dirLabel = document.createElement('label');
    dirLabel.style.cssText = `display:flex;flex-direction:column;gap:4px;font-size:12px;color:${p.labelText}`;
    dirLabel.textContent = '保存目录';
    const dirSelect = document.createElement('select');
    dirSelect.style.cssText = `padding:7px 10px;border-radius:8px;border:1px solid ${p.border};background:${p.inputBg};color:${p.panelText};font-size:13px;outline:none`;
    dirLabel.appendChild(dirSelect);

    function refreshDirs(): void {
      const selected = servers.find((s) => s.id === serverSelect.value) ?? servers[0]!;
      dirSelect.innerHTML = '';
      const defDir = selected.defaultDirectory?.trim() ?? '';
      const defOpt = document.createElement('option');
      defOpt.value = defDir;
      defOpt.textContent = defDir ? `默认目录 (${defDir})` : '下载器默认目录';
      dirSelect.appendChild(defOpt);
      for (const d of selected.directories ?? []) {
        const path = d.path?.trim();
        if (!path) continue;
        const opt = document.createElement('option');
        opt.value = path;
        const name = d.name?.trim();
        opt.textContent = name && name !== path ? `${name} · ${path}` : path;
        dirSelect.appendChild(opt);
      }
      if (!defDir && (selected.directories?.length ?? 0) === 1) {
        dirSelect.value = selected.directories![0]!.path.trim();
      }
    }

    serverSelect.addEventListener('change', refreshDirs);
    refreshDirs();

    const footer = document.createElement('div');
    footer.style.cssText = 'display:flex;gap:8px;margin-top:2px';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.textContent = '确认下载';
    confirmBtn.style.cssText = 'flex:1;padding:8px 12px;border:0;border-radius:8px;background:#e45b4f;color:#fff;font-weight:600;font-size:13px;cursor:pointer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = '取消';
    cancelBtn.style.cssText = `padding:8px 14px;border:1px solid ${p.border};border-radius:8px;background:${p.btnBg};color:${p.btnText};font-size:13px;cursor:pointer`;
    cancelBtn.addEventListener('click', closeConfigModal);
    confirmBtn.addEventListener('click', () => {
      const serverId = serverSelect.value;
      const directory = dirSelect.value;
      closeConfigModal();
      void startGrabAndPush(urls, button, { serverId, directory });
    });
    footer.append(confirmBtn, cancelBtn);

    panel.append(header, hint, serverLabel, dirLabel, footer);
    (document.body ?? document.documentElement).appendChild(panel);
  }

  async function pushToBackground(
    serverId: string,
    directory: string,
    items: GrabbedTorrent[],
  ): Promise<{ ok: boolean; message: string }> {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: 'pocket-evo-push-torrents',
          serverId,
          directory,
          host: location.host,
          items: items.map((i) => ({ base64: i.base64, filename: i.filename })),
        },
        (response?: { ok?: boolean; message?: string }) => {
          const err = chrome.runtime.lastError;
          if (err) {
            resolve({ ok: false, message: `扩展通信失败：${err.message}` });
            return;
          }
          resolve({
            ok: Boolean(response?.ok),
            message: response?.message || (response?.ok ? '推送成功' : '推送失败'),
          });
        },
      );
    });
  }

  async function startGrabAndPush(
    urls: string[],
    button: HTMLButtonElement,
    overrideTarget?: { serverId: string; directory: string },
  ): Promise<void> {
    if (urls.length === 0 || batchRunning) return;

    let target = overrideTarget;
    if (!target) {
      const servers = await loadFloatServers();
      const resolved = resolveFloatTarget(servers);
      if (resolved.kind === 'no-server') {
        toast('尚未配置下载器，请先在 ReelEvo 扩展设置中添加下载器');
        return;
      }
      if (resolved.kind === 'need-selection') {
        openConfigModal(urls, servers, resolved.serverId, resolved.reason, button);
        return;
      }
      target = { serverId: resolved.server.id, directory: resolved.directory };
    }

    if (urls.length === 1) {
      button.textContent = '抓取并推送中…';
      button.disabled = true;
      try {
        const grabbed = await grabOne(urls[0]!);
        if (!grabbed.ok) {
          toast(`抓取失败：${grabbed.error}`);
          return;
        }
        const res = await pushToBackground(target.serverId, target.directory, [grabbed.item]);
        button.textContent = res.ok ? '已推送' : '推送失败';
        toast(res.message);
      } catch (error) {
        toast(`发送失败：${error instanceof Error ? error.message : '未知错误'}`);
      } finally {
        window.setTimeout(() => { button.disabled = false; button.textContent = BUTTON_LABEL; }, 1800);
      }
      return;
    }

    if (urls.length > 15) {
      const estSeconds = Math.ceil(urls.length * 0.75);
      const ok = window.confirm(
        `即将连续抓取 ${urls.length} 个种子（已启用防风控慢速串行模式，约需 ${estSeconds} 秒）。数量较多时部分站点仍可能触发下载频率限制，是否继续？`,
      );
      if (!ok) return;
    }

    batchRunning = true;
    batchAbortRequested = false;
    button.disabled = false;
    button.textContent = `抓取中 0/${urls.length} (点此停止)`;
    try {
      const { items, failedCount, firstError, abortedReason } = await grabMany(urls, (done, total) => {
        if (!batchAbortRequested) {
          button.textContent = `抓取中 ${done}/${total} (点此停止)`;
        }
      });
      if (items.length === 0) {
        toast(
          abortedReason === 'rate-limit'
            ? `站点触发限流/风控（${firstError ?? '请稍后再试'}），已停止抓取`
            : abortedReason === 'user'
              ? '已取消批量抓取'
              : `批量抓取失败：${firstError ?? '未获取到有效种子'}`,
        );
        return;
      }
      button.disabled = true;
      button.textContent = `正在推送 (${items.length})…`;
      const res = await pushToBackground(target.serverId, target.directory, items);
      button.textContent = res.ok ? '已推送' : '部分失败';
      const prefix = abortedReason === 'rate-limit'
        ? '站点触发限流已提前停止；'
        : abortedReason === 'user'
          ? '已停止继续抓取；'
          : failedCount > 0
            ? `${failedCount} 个抓取失败；`
            : '';
      toast(`${prefix}${res.message}`);
    } catch (error) {
      toast(`批量推送失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      batchRunning = false;
      batchAbortRequested = false;
      window.setTimeout(() => { button.disabled = false; button.textContent = BUTTON_LABEL; }, 2000);
    }
  }

  function closePicker(): void {
    document.getElementById('pocket-evo-float-picker')?.remove();
  }

  function openPicker(torrents: DetectedTorrent[], button: HTMLButtonElement): void {
    closePicker();
    const p = getFloatPalette();
    const panel = document.createElement('div');
    panel.id = 'pocket-evo-float-picker';
    panel.style.cssText = `position:fixed;right:20px;bottom:66px;z-index:2147483647;width:min(440px,calc(100vw - 32px));max-height:72vh;display:flex;flex-direction:column;background:${p.panelBg};color:${p.panelText};color-scheme:${p.colorScheme};border:1px solid ${p.border};border-radius:14px;box-shadow:${p.shadow};font:13px/1.45 -apple-system,PingFang SC,sans-serif;overflow:hidden`;

    const header = document.createElement('div');
    header.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid ${p.border};font-weight:600`;
    const title = document.createElement('span');
    title.textContent = `选择要下载的种子（共 ${torrents.length} 个）`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = `border:0;background:transparent;color:${p.mutedText};font-size:18px;line-height:1;cursor:pointer;padding:2px 6px`;
    closeBtn.addEventListener('click', closePicker);
    header.append(title, closeBtn);

    const toolbar = document.createElement('div');
    toolbar.style.cssText = `display:flex;gap:8px;align-items:center;padding:8px 14px;border-bottom:1px solid ${p.border}`;
    const filterInput = document.createElement('input');
    filterInput.type = 'text';
    filterInput.placeholder = '筛选版本 / 分辨率 / 关键词…';
    filterInput.style.cssText = `flex:1;min-width:0;padding:6px 10px;border-radius:8px;border:1px solid ${p.border};background:${p.inputBg};color:${p.panelText};font-size:12px;outline:none`;
    const toggleAllBtn = document.createElement('button');
    toggleAllBtn.type = 'button';
    toggleAllBtn.textContent = '全选';
    toggleAllBtn.style.cssText = `padding:6px 10px;border-radius:8px;border:1px solid ${p.border};background:${p.btnBg};color:${p.btnText};font-size:12px;cursor:pointer;white-space:nowrap`;
    toolbar.append(filterInput, toggleAllBtn);

    const listWrap = document.createElement('div');
    listWrap.style.cssText = 'overflow-y:auto;flex:1;padding:6px 10px;display:flex;flex-direction:column;gap:4px';

    const selectedUrls = new Set<string>();
    const rowElements: Array<{ el: HTMLLabelElement; checkbox: HTMLInputElement; item: DetectedTorrent }> = [];

    const footer = document.createElement('div');
    footer.style.cssText = `display:flex;gap:8px;padding:10px 14px;border-top:1px solid ${p.border};background:${p.footerBg}`;
    const downloadSelectedBtn = document.createElement('button');
    downloadSelectedBtn.type = 'button';
    downloadSelectedBtn.style.cssText = 'flex:1;padding:8px 12px;border:0;border-radius:8px;background:#e45b4f;color:#fff;font-weight:600;font-size:12.5px;cursor:pointer';
    const downloadAllBtn = document.createElement('button');
    downloadAllBtn.type = 'button';
    downloadAllBtn.textContent = `批量下载全部 (${torrents.length})`;
    downloadAllBtn.style.cssText = `padding:8px 12px;border:1px solid ${p.border};border-radius:8px;background:${p.btnBg};color:${p.btnText};font-weight:600;font-size:12.5px;cursor:pointer;white-space:nowrap`;

    function syncCounts(): void {
      const count = selectedUrls.size;
      downloadSelectedBtn.textContent = `下载所选 (${count})`;
      downloadSelectedBtn.disabled = count === 0;
      downloadSelectedBtn.style.opacity = count === 0 ? '0.45' : '1';
      const visible = rowElements.filter((row) => row.el.style.display !== 'none');
      const allVisibleChecked = visible.length > 0 && visible.every((row) => selectedUrls.has(row.item.url));
      toggleAllBtn.textContent = allVisibleChecked ? '取消全选' : '全选';
    }

    for (const item of torrents) {
      const row = document.createElement('label');
      row.style.cssText = `display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border-radius:8px;cursor:pointer;background:${p.rowBg}`;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.style.cssText = 'margin-top:3px;accent-color:#e45b4f;cursor:pointer';
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedUrls.add(item.url);
        else selectedUrls.delete(item.url);
        syncCounts();
      });
      const textCol = document.createElement('div');
      textCol.style.cssText = 'flex:1;min-width:0';
      const nameSpan = document.createElement('div');
      nameSpan.textContent = item.label;
      nameSpan.style.cssText = `font-size:12.5px;color:${p.panelText};word-break:break-word`;
      textCol.appendChild(nameSpan);
      if (item.size) {
        const sizeSpan = document.createElement('div');
        sizeSpan.textContent = item.size;
        sizeSpan.style.cssText = `font-size:11px;color:${p.mutedText};margin-top:2px`;
        textCol.appendChild(sizeSpan);
      }
      row.append(checkbox, textCol);
      listWrap.appendChild(row);
      rowElements.push({ el: row, checkbox, item });
    }

    filterInput.addEventListener('input', () => {
      const q = filterInput.value.trim().toLowerCase();
      for (const row of rowElements) {
        const match = !q || row.item.label.toLowerCase().includes(q) || row.item.size.toLowerCase().includes(q);
        row.el.style.display = match ? 'flex' : 'none';
      }
      syncCounts();
    });

    toggleAllBtn.addEventListener('click', () => {
      const visible = rowElements.filter((row) => row.el.style.display !== 'none');
      const allChecked = visible.length > 0 && visible.every((row) => selectedUrls.has(row.item.url));
      for (const row of visible) {
        row.checkbox.checked = !allChecked;
        if (allChecked) selectedUrls.delete(row.item.url);
        else selectedUrls.add(row.item.url);
      }
      syncCounts();
    });

    downloadSelectedBtn.addEventListener('click', () => {
      const picked = torrents.filter((item) => selectedUrls.has(item.url)).map((item) => item.url);
      if (picked.length === 0) return;
      closePicker();
      void startGrabAndPush(picked, button);
    });

    downloadAllBtn.addEventListener('click', () => {
      closePicker();
      void startGrabAndPush(torrents.map((item) => item.url), button);
    });

    syncCounts();
    footer.append(downloadSelectedBtn, downloadAllBtn);
    panel.append(header, toolbar, listWrap, footer);
    (document.body ?? document.documentElement).appendChild(panel);
  }

  async function handleClick(button: HTMLButtonElement): Promise<void> {
    if (batchRunning) {
      batchAbortRequested = true;
      button.textContent = '正在停止…';
      return;
    }
    if (document.getElementById('pocket-evo-float-picker') || document.getElementById('pocket-evo-float-config')) {
      closePicker();
      closeConfigModal();
      return;
    }
    const torrents = findTorrents();
    if (torrents.length === 0) {
      toast('当前页面未检测到种子链接');
      return;
    }
    if (torrents.length === 1) {
      await startGrabAndPush([torrents[0]!.url], button);
      return;
    }
    openPicker(torrents, button);
  }

  function inject(): void {
    if (document.getElementById('pocket-evo-float')) return;
    const button = document.createElement('button');
    button.id = 'pocket-evo-float';
    button.type = 'button';
    button.textContent = BUTTON_LABEL;
    button.style.cssText = 'all:initial;position:fixed!important;right:20px!important;bottom:20px!important;z-index:2147483646!important;box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;margin:0!important;padding:10px 16px!important;border:0!important;border-radius:999px!important;background:#e45b4f!important;color:#fffaf8!important;font:600 13px/1 -apple-system,PingFang SC,sans-serif!important;white-space:nowrap!important;cursor:pointer!important;box-shadow:0 6px 18px rgba(228,91,79,.32)!important';
    button.addEventListener('click', () => { void handleClick(button); });
    (document.body ?? document.documentElement).appendChild(button);
  }

  async function init(): Promise<void> {
    const stored = await chrome.storage.local.get([SETTING_KEY, THEME_KEY]);
    const rawTheme = stored[THEME_KEY];
    currentThemePref = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : 'system';
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && THEME_KEY in changes) {
          const next = changes[THEME_KEY]?.newValue;
          currentThemePref = next === 'light' || next === 'dark' ? next : 'system';
        }
      });
    }
    if (stored[SETTING_KEY] === false) return;
    const refresh = () => {
      const hasTorrents = findTorrents().length > 0;
      const existing = document.getElementById('pocket-evo-float');
      if (hasTorrents && !existing) inject();
      else if (!hasTorrents && existing && !batchRunning) existing.remove();
    };
    refresh();
    let timer: number | undefined;
    const scheduleRefresh = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 350);
    };
    const root = document.body ?? document.documentElement;
    if (root && typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(scheduleRefresh);
      observer.observe(root, { childList: true, subtree: true });
    }
    window.addEventListener('popstate', scheduleRefresh);
    window.addEventListener('hashchange', scheduleRefresh);
  }

  void init();
})();
