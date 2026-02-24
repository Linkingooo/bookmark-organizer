/* ════════════════════════════════════════════════════════
   书签管理器 app.js
   功能：浏览 / 搜索 / 新建文件夹 / 排序 / 查重 / 自动分类
   ════════════════════════════════════════════════════════ */

// ── State ─────────────────────────────────────────────────────────────────
const state = {
  currentFolderId: '1',
  searchQuery: '',
  ctxTarget: null,    // { id, type:'url'|'folder', title, url }
};

// ── Helpers ───────────────────────────────────────────────────────────────
function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function favicon(url) {
  try {
    const origin = new URL(url).origin;
    return `https://www.google.com/s2/favicons?domain=${origin}&sz=32`;
  } catch { return ''; }
}
function getDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

let _toastTimer = 0;
function toast(msg, dur = 2200) {
  clearTimeout(_toastTimer);
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  _toastTimer = setTimeout(() => el.classList.remove('show'), dur);
}

// ── Bookmark data helpers ─────────────────────────────────────────────────
async function getTree() {
  const [root] = await chrome.bookmarks.getTree();
  return root;
}

function findNode(node, id) {
  if (node.id === id) return node;
  for (const c of node.children || []) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return null;
}

function getPathTo(node, id, path = []) {
  if (!node) return null;
  const cur = [...path, { id: node.id, title: node.title }];
  if (node.id === id) return cur;
  for (const c of node.children || []) {
    const f = getPathTo(c, id, cur);
    if (f) return f;
  }
  return null;
}

function flattenUrls(node, folderPath = '') {
  const out = [];
  if (node.url) {
    out.push({ id: node.id, title: node.title || '', url: node.url, folderPath });
  }
  const name = node.title || '';
  const nextPath = name ? (folderPath ? folderPath + ' / ' + name : name) : folderPath;
  for (const c of node.children || []) out.push(...flattenUrls(c, nextPath));
  return out;
}

// ── Navigate ──────────────────────────────────────────────────────────────
async function navigate(folderId) {
  state.currentFolderId = folderId;
  state.searchQuery = '';
  document.getElementById('search-input').value = '';
  await renderAll();
}

// ── Render all ────────────────────────────────────────────────────────────
async function renderAll() {
  const tree = await getTree();
  renderSidebar(tree);
  if (state.searchQuery) {
    renderSearch(state.searchQuery, tree);
  } else {
    const node = findNode(tree, state.currentFolderId);
    renderBreadcrumb(state.currentFolderId, tree);
    renderGrid(node ? node.children || [] : []);
  }
}

// ── Sidebar ───────────────────────────────────────────────────────────────
function renderSidebar(tree) {
  const el = document.getElementById('folder-tree');
  el.innerHTML = '';
  // Show bookmark bar and other bookmarks
  for (const root of tree.children || []) {
    if (root.id === '3') continue; // skip synced/mobile
    renderTreeNode(el, root, 0);
  }
}

function renderTreeNode(parent, node, depth) {
  if (node.url) return; // skip URL items
  const div = document.createElement('div');
  div.className = 'tree-item' + (node.id === state.currentFolderId ? ' active' : '');
  div.style.paddingLeft = (depth * 12 + 12) + 'px';
  div.innerHTML = `<span class="tree-icon">📁</span><span class="tree-label">${esc(node.title || '(无标题)')}</span>`;
  div.dataset.id = node.id;
  div.addEventListener('click', () => navigate(node.id));

  // drag-over target
  div.addEventListener('dragover', e => { e.preventDefault(); div.classList.add('drag-over'); });
  div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
  div.addEventListener('drop', async e => {
    e.preventDefault();
    div.classList.remove('drag-over');
    const dragId = e.dataTransfer.getData('bm-id');
    if (dragId && dragId !== node.id) {
      try {
        await chrome.bookmarks.move(dragId, { parentId: node.id });
        toast('已移动');
        renderAll();
      } catch (err) { toast('无法移动到该位置'); }
    }
  });

  parent.appendChild(div);
  for (const c of node.children || []) renderTreeNode(parent, c, depth + 1);
}

// ── Breadcrumb ────────────────────────────────────────────────────────────
function renderBreadcrumb(folderId, tree) {
  const el = document.getElementById('breadcrumb');
  const path = getPathTo(tree, folderId) || [];
  el.innerHTML = path.filter(p => p.id !== '0').map((p, i) => {
    const last = i === path.length - 1;
    return `<span class="bc-item${last ? ' bc-current' : ''}" data-id="${p.id}">${esc(p.title || '根')}</span>` +
           (last ? '' : '<span class="bc-sep"> › </span>');
  }).join('');
  el.querySelectorAll('.bc-item').forEach(el => {
    el.addEventListener('click', () => navigate(el.dataset.id));
  });
}

// ── Grid ──────────────────────────────────────────────────────────────────
function renderGrid(items) {
  const grid = document.getElementById('bookmark-grid');
  const countEl = document.getElementById('item-count');
  grid.innerHTML = '';

  if (!items.length) {
    countEl.textContent = '';
    grid.innerHTML = '<div class="empty-state">📭 这个文件夹是空的</div>';
    return;
  }

  const folders = items.filter(i => !i.url);
  const urls    = items.filter(i =>  i.url);
  countEl.textContent = `${folders.length} 个文件夹 · ${urls.length} 个书签`;

  for (const item of [...folders, ...urls]) {
    grid.appendChild(makeCard(item));
  }
}

function makeCard(item) {
  const div = document.createElement('div');
  const isFolder = !item.url;
  div.className = 'bm-card' + (isFolder ? ' folder' : '');
  div.dataset.id = item.id;
  div.draggable = true;

  const iconHtml = isFolder
    ? `<div class="card-icon">📁</div>`
    : `<div class="card-icon"><img class="card-favicon" src="${esc(favicon(item.url))}" onerror="this.style.display='none'"></div>`;

  const urlHtml = !isFolder
    ? `<div class="card-url">${esc(item.url.replace(/^https?:\/\//, '').substring(0, 40))}</div>`
    : '';

  div.innerHTML = `${iconHtml}
    <div class="card-title">${esc(item.title || item.url || '(无标题)')}</div>
    ${urlHtml}`;

  // Click: navigate folder or open URL
  div.addEventListener('click', e => {
    if (isFolder) {
      navigate(item.id);
    } else {
      chrome.tabs.create({ url: item.url });
    }
  });

  // Right-click: context menu
  div.addEventListener('contextmenu', e => {
    e.preventDefault();
    state.ctxTarget = { id: item.id, type: isFolder ? 'folder' : 'url', title: item.title, url: item.url };
    showCtx(e.clientX, e.clientY, isFolder);
  });

  // Drag
  div.addEventListener('dragstart', e => {
    e.dataTransfer.setData('bm-id', item.id);
    div.classList.add('dragging');
  });
  div.addEventListener('dragend', () => div.classList.remove('dragging'));

  // Drop (folder cards can receive)
  if (isFolder) {
    div.addEventListener('dragover', e => { e.preventDefault(); div.classList.add('drag-over'); });
    div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
    div.addEventListener('drop', async e => {
      e.preventDefault();
      div.classList.remove('drag-over');
      const dragId = e.dataTransfer.getData('bm-id');
      if (dragId && dragId !== item.id) {
        try {
          await chrome.bookmarks.move(dragId, { parentId: item.id });
          toast('已移动');
          renderAll();
        } catch (err) { toast('无法移动到该位置'); }
      }
    });
  }

  return div;
}

// ── Search ────────────────────────────────────────────────────────────────
function renderSearch(query, tree) {
  const grid   = document.getElementById('bookmark-grid');
  const countEl= document.getElementById('item-count');
  const bcEl   = document.getElementById('breadcrumb');
  bcEl.innerHTML = `<span style="color:#555d78">搜索：${esc(query)}</span>`;
  grid.innerHTML = '';

  const all = flattenUrls(tree);
  const q = query.toLowerCase();
  const results = all.filter(bm =>
    bm.title.toLowerCase().includes(q) || bm.url.toLowerCase().includes(q)
  );

  countEl.textContent = `找到 ${results.length} 个结果`;
  if (!results.length) {
    grid.innerHTML = '<div class="empty-state">🔍 没有找到匹配的书签</div>';
    return;
  }
  for (const bm of results) grid.appendChild(makeCard(bm));
}

// ── Context menu ──────────────────────────────────────────────────────────
function showCtx(x, y, isFolder) {
  const menu = document.getElementById('ctx-menu');
  const openItem = menu.querySelector('[data-action="open"]');
  openItem.style.display = isFolder ? 'none' : '';
  menu.style.display = 'block';

  // Keep inside window
  const mw = 180, mh = 110;
  menu.style.left = Math.min(x, window.innerWidth  - mw) + 'px';
  menu.style.top  = Math.min(y, window.innerHeight - mh) + 'px';
}
function hideCtx() {
  document.getElementById('ctx-menu').style.display = 'none';
}

// ── Modal ─────────────────────────────────────────────────────────────────
let _modalAC = null; // AbortController for cleaning up all modal listeners
function showModal(title, defaultVal = '') {
  // Abort any previous modal listeners to prevent accumulation
  if (_modalAC) _modalAC.abort();
  _modalAC = new AbortController();
  const signal = _modalAC.signal;

  return new Promise(resolve => {
    document.getElementById('modal-title').textContent = title;
    const inp = document.getElementById('modal-input');
    inp.value = defaultVal;
    document.getElementById('modal-overlay').classList.remove('hidden');
    inp.focus(); inp.select();

    const finish = (val) => {
      _modalAC.abort(); // remove ALL listeners at once
      document.getElementById('modal-overlay').classList.add('hidden');
      resolve(val);
    };

    document.getElementById('modal-ok').addEventListener('click', () => finish(inp.value.trim()), { signal });
    document.getElementById('modal-cancel').addEventListener('click', () => finish(null), { signal });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') finish(inp.value.trim());
      if (e.key === 'Escape') finish(null);
    }, { signal });
  });
}

// ── Sort ──────────────────────────────────────────────────────────────────
let sortMode = 'alpha'; // 'alpha' | 'domain'

async function sortCurrent() {
  const tree = await getTree();
  const node = findNode(tree, state.currentFolderId);
  if (!node || !node.children) return;

  const children = [...node.children];

  if (sortMode === 'domain') {
    // 按网站域名分组：文件夹在前，URL 按域名聚合，同域名内按标题排序
    children.sort((a, b) => {
      const af = !a.url, bf = !b.url;
      if (af !== bf) return af ? -1 : 1;
      if (af && bf) return (a.title || '').localeCompare(b.title || '', 'zh-CN');
      const da = getDomain(a.url), db = getDomain(b.url);
      if (da !== db) return da.localeCompare(db);
      return (a.title || '').localeCompare(b.title || '', 'zh-CN');
    });
    toast('✅ 已按网站分组');
    sortMode = 'alpha';
    document.getElementById('btn-sort').textContent = '↕ 按名称排序';
  } else {
    // 按名称排序
    children.sort((a, b) => {
      const af = !a.url, bf = !b.url;
      if (af !== bf) return af ? -1 : 1;
      return (a.title || '').localeCompare(b.title || '', 'zh-CN');
    });
    toast('✅ 已按名称排序');
    sortMode = 'domain';
    document.getElementById('btn-sort').textContent = '↕ 按网站分组';
  }

  for (let i = 0; i < children.length; i++) {
    await chrome.bookmarks.move(children[i].id, { parentId: state.currentFolderId, index: i });
  }
  renderAll();
}

// ── Duplicate finder ──────────────────────────────────────────────────────
async function showDupes() {
  const tree = await getTree();
  const all  = flattenUrls(tree);

  const byUrl = new Map();
  for (const bm of all) {
    const key = bm.url.replace(/\/$/, '');
    if (!byUrl.has(key)) byUrl.set(key, []);
    byUrl.get(key).push(bm);
  }

  const groups = [...byUrl.values()].filter(g => g.length > 1);
  const content = document.getElementById('dupes-content');
  content.innerHTML = '';

  if (!groups.length) {
    content.innerHTML = '<div class="no-dupes">🎉 没有找到重复书签</div>';
    document.getElementById('dupes-overlay').classList.remove('hidden');
    return;
  }

  for (const group of groups) {
    const div = document.createElement('div');
    div.className = 'dupe-group';
    div.innerHTML = `<div class="dupe-url">${esc(group[0].url)}</div>`;
    for (const bm of group) {
      const item = document.createElement('div');
      item.className = 'dupe-item';
      item.innerHTML = `
        <span class="di-title">${esc(bm.title || '(无标题)')}</span>
        <span class="di-folder">${esc(bm.folderPath)}</span>
        <button data-id="${bm.id}">删除</button>`;
      item.querySelector('button').addEventListener('click', async (e) => {
        const id = e.target.dataset.id;
        await chrome.bookmarks.remove(id);
        e.target.closest('.dupe-item').remove();
        toast('已删除');
        renderAll();
      });
      div.appendChild(item);
    }
    content.appendChild(div);
  }

  document.getElementById('dupes-overlay').classList.remove('hidden');
}

// ── Auto classify ─────────────────────────────────────────────────────────
function categorize(url, title, folderPath) {
  const u = url.toLowerCase();
  const n = title.toLowerCase();
  const f = folderPath.toLowerCase();
  const t = u + ' ' + n + ' ' + f;

  // 常用
  if (['github.com','gmail.com','youtube.com','leetcode','shadertoy','desmos',
       'google.com/drive','notion.so','feishu','yuque'].some(x => u.includes(x))) return '常用';
  if (['bilibili.com','zhihu.com/question','chatgpt','claude.ai','deepseek','kimi']
       .some(x => u.includes(x))) return '常用';

  // 毕业设计
  if (['smpl','rignet','motion capture','mocap','skinning','blend shape',
       'character animation','pose estimation','body model','human pose',
       'skeleton','retarget','3d human','cloth sim','garment',
       '毕设','毕业','人体','动作捕捉','蒙皮','骨骼','姿态估计'].some(x => t.includes(x))) return '毕业设计';
  if (['毕设','毕业','graduation','thesis'].some(x => f.includes(x))) return '毕业设计';

  // 虚幻引擎
  if (['unreal','unrealengine','ue4','ue5','uobject','uclass',
       'blueprint','niagara','lumen','nanite','虚幻'].some(x => t.includes(x))) {
    if (['slate','umg','widget','ui框架'].some(x => t.includes(x))) return '虚幻引擎/Slate与UI';
    if (['插件','plugin','module'].some(x => t.includes(x))) return '虚幻引擎/插件开发';
    if (['渲染','render','shader','lumen','nanite','material'].some(x => t.includes(x))) return '虚幻引擎/渲染';
    return '虚幻引擎/开发基础';
  }

  // Unity
  if (['unity','unity3d','unitypackage','assetstore','hdrp','scriptable render',
       'monobehaviour','coroutine','unity asset','unity learn','unity doc'].some(x => t.includes(x)))
    return 'Unity开发';

  // 图形渲染 细分
  if (['physically based','pbr','brdf','microfacet','fresnel','roughness metallic'].some(x => t.includes(x))) return '图形渲染/PBR';
  if (['卡通','toon','cel shad','anime shad','风格化渲染','npr'].some(x => t.includes(x))) return '图形渲染/卡通渲染';
  if (['ray trac','path trac','光线追踪','raymarching','ray march'].some(x => t.includes(x))) return '图形渲染/光线追踪';
  if (['体积云','volumetric','atmosphere','sky render','cloud render'].some(x => t.includes(x))) return '图形渲染/体积云';
  if (['hair','fur','strand','毛发','头发渲染'].some(x => t.includes(x))) return '图形渲染/毛发渲染';
  if (['software render','软渲染','cpu render','rasteriz'].some(x => t.includes(x))) return '图形渲染/软渲染器';
  if (['gpu arch','gpu performance','nv arch','amd arch','simd','warp',
       'compute shader','rdna','turing','lovelace'].some(x => t.includes(x))) return '图形渲染/GPU架构';
  if (['procedur','perlin','voronoi','程序化纹理','shadergraph','shader graph'].some(x => t.includes(x))) return '图形渲染/程序化纹理';
  if (['vfx','visual effect','particle','特效'].some(x => t.includes(x))) return '图形渲染/VFX';
  if (['renderdoc','性能优化','overdraw','drawcall','draw call','gpu profil'].some(x => t.includes(x))) return '图形渲染/性能优化';
  if (['vegetation','foliage','terrain render','植被','地形渲染'].some(x => t.includes(x))) return '图形渲染/几何与植被';
  if (['skin render','sss','subsurface scatter','eye render','角色渲染'].some(x => t.includes(x))) return '图形渲染/角色渲染';
  if (['opengl','vulkan','directx','dx12','webgl','glsl','hlsl',
       'learnopengl','图形学','渲染管线','render pipeline',
       'shadow map','deferred','ssao','ssr','bloom','tone map',
       'msaa','fxaa','taa'].some(x => t.includes(x))) return '图形渲染/图形学基础';
  if (['urp','scriptable render pipeline','srp','rendererfeature'].some(x => t.includes(x))) return '图形渲染/URP管线';
  if (['normalmap','bake','贴图','substance','quixel','megascan'].some(x => t.includes(x))) return '图形渲染/贴图资源';
  if (['shader','shadertoy','着色器','渲染','光照','阴影',
       'realtime render','siggraph','graphics'].some(x => t.includes(x))) return '图形渲染/博客与教程';

  // 3D工具
  if (['blender','blender.org'].some(x => t.includes(x))) return '3D工具/Blender';
  if (['maya','autodesk maya'].some(x => t.includes(x))) return '3D工具/Maya';
  if (['houdini','substance painter','marvelous','zbrush','3dsmax','cinema4d'].some(x => t.includes(x))) return '3D工具/其他工具';
  if (['polyhaven','ambientcg','cgbookcase'].some(x => t.includes(x))) return '3D工具/贴图资源';

  // 求职
  if (['面经','面试','intern','实习','recruit','岗位','校招','社招','牛客'].some(x => t.includes(x))) return '求职资源/面经';
  if (['university','college','admission','申请','研究生','master','phd'].some(x => t.includes(x))) return '求职资源/学校申请';

  // 算法
  if (['algorithm','data struct','dynamic prog','binary search','刷题'].some(x => t.includes(x))) return '算法刷题';

  // 游戏设计
  if (['game design','game dev','gamedev','gdc','gameplay','level design','游戏设计','游戏开发'].some(x => t.includes(x))) return '游戏设计';

  // 生活娱乐
  if (['旅游','机票','酒店','airbnb','booking.com','tripadvisor'].some(x => t.includes(x))) return '生活娱乐/旅游';
  if (['music','spotify','163.com/music','qqmusic','kugou','音乐'].some(x => t.includes(x))) return '生活娱乐/音乐';
  if (['bilibili','douyin','tiktok','weibo','twitter','instagram','reddit'].some(x => t.includes(x))) return '生活娱乐';

  // 编程工具
  if (['stackoverflow','cppreference','vscode','jetbrains','cmake','docker','linux','编程','开发文档'].some(x => t.includes(x))) return '编程工具';

  // 工作
  if (['jira','confluence','slack','teams','zoom','trello','asana'].some(x => t.includes(x))) return '工作相关';

  // 工具
  if (['convert','calculator','regex','base64','color pick','在线工具'].some(x => t.includes(x))) return '工具';

  return '待整理';
}

async function runAutoClassify() {
  const progEl  = document.getElementById('a-prog');
  const labelEl = document.getElementById('a-label');
  const logEl   = document.getElementById('a-log');

  function setP(pct, msg) {
    progEl.style.width = pct + '%';
    labelEl.textContent = msg;
  }
  function addLog(msg) {
    const d = document.createElement('div'); d.textContent = msg;
    logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight;
  }

  document.getElementById('auto-confirm').classList.add('hidden');
  document.getElementById('auto-progress').classList.remove('hidden');

  try {
    setP(5, '读取书签…');
    const tree = await getTree();
    const roots = tree.children; // bookmark_bar, other, synced

    setP(10, '展开书签…');
    let all = [];
    for (const root of roots) {
      for (const c of root.children || []) all.push(...flattenUrls(c));
    }
    addLog(`读取 ${all.length} 个书签`);

    setP(15, '去重…');
    const seen = new Set(), unique = [];
    for (const bm of all) {
      const k = bm.url.replace(/\/$/, '');
      if (!seen.has(k)) { seen.add(k); unique.push(bm); }
    }
    const dupCount = all.length - unique.length;
    addLog(`去重：移除 ${dupCount} 个，剩余 ${unique.length} 个`);

    setP(20, '分类…');
    const buckets = new Map();
    for (const bm of unique) {
      const c = categorize(bm.url, bm.title, bm.folderPath);
      if (!buckets.has(c)) buckets.set(c, []);
      buckets.get(c).push(bm);
    }
    addLog(`分类完成`);

    setP(30, '清除旧结构…');
    for (const root of roots) {
      for (const c of [...(root.children || [])]) {
        try { await chrome.bookmarks.removeTree(c.id); }
        catch { try { await chrome.bookmarks.remove(c.id); } catch {} }
      }
    }
    addLog('旧结构已清除');

    const BAR = '1';
    let done = 0;
    const total = unique.length;

    async function addBms(parentId, cat) {
      // 先按域名分组排序，相同网站的书签放一起
      const items = [...(buckets.get(cat) || [])];
      items.sort((a, b) => {
        const da = getDomain(a.url), db = getDomain(b.url);
        if (da !== db) return da.localeCompare(db);
        return (a.title || '').localeCompare(b.title || '', 'zh-CN');
      });
      for (const bm of items) {
        await chrome.bookmarks.create({ parentId, title: bm.title || bm.url, url: bm.url });
        done++;
        setP(30 + Math.floor(done / total * 65), `添加书签 ${done}/${total}…`);
      }
    }
    async function mkf(parentId, name) {
      return (await chrome.bookmarks.create({ parentId, title: name })).id;
    }

    // 创建所有文件夹和书签
    addLog('创建新结构…');

    const fCommon = await mkf(BAR, '常用'); await addBms(fCommon, '常用'); addLog('✓ 常用');

    const fRender = await mkf(BAR, '图形渲染');
    for (const sub of ['博客与教程','PBR','卡通渲染','URP管线','光线追踪','图形学基础',
                        '软渲染器','毛发渲染','体积云','几何与植被','角色渲染','GPU架构',
                        '程序化纹理','VFX','性能优化','工具与插件','贴图资源']) {
      const f = await mkf(fRender, sub); await addBms(f, '图形渲染/' + sub);
    }
    addLog('✓ 图形渲染');

    const fUnity = await mkf(BAR, 'Unity开发'); await addBms(fUnity, 'Unity开发'); addLog('✓ Unity开发');

    const fUE = await mkf(BAR, '虚幻引擎');
    for (const sub of ['渲染','开发基础','Slate与UI','插件开发']) {
      const f = await mkf(fUE, sub); await addBms(f, '虚幻引擎/' + sub);
    }
    addLog('✓ 虚幻引擎');

    const f3D = await mkf(BAR, '3D工具');
    for (const sub of ['Blender','Maya','其他工具','贴图资源']) {
      const f = await mkf(f3D, sub); await addBms(f, '3D工具/' + sub);
    }
    addLog('✓ 3D工具');

    const fThesis = await mkf(BAR, '毕业设计'); await addBms(fThesis, '毕业设计'); addLog('✓ 毕业设计');

    const fJob = await mkf(BAR, '求职资源');
    for (const sub of ['面经','岗位信息','学校申请']) {
      const f = await mkf(fJob, sub); await addBms(f, '求职资源/' + sub);
    }
    addLog('✓ 求职资源');

    const fAlgo = await mkf(BAR, '算法刷题'); await addBms(fAlgo, '算法刷题'); addLog('✓ 算法刷题');

    const fLife = await mkf(BAR, '生活娱乐');
    for (const sub of ['旅游','音乐']) { const f = await mkf(fLife, sub); await addBms(f, '生活娱乐/' + sub); }
    await addBms(fLife, '生活娱乐');
    addLog('✓ 生活娱乐');

    const fGame = await mkf(BAR, '游戏设计'); await addBms(fGame, '游戏设计'); addLog('✓ 游戏设计');
    const fCode = await mkf(BAR, '编程工具'); await addBms(fCode, '编程工具'); addLog('✓ 编程工具');
    const fWork = await mkf(BAR, '工作相关'); await addBms(fWork, '工作相关'); addLog('✓ 工作相关');
    const fTool = await mkf(BAR, '工具');     await addBms(fTool, '工具');     addLog('✓ 工具');
    const fMisc = await mkf(BAR, '待整理');   await addBms(fMisc, '待整理');   addLog('✓ 待整理');

    setP(100, '完成！');

    document.getElementById('auto-progress').classList.add('hidden');
    document.getElementById('auto-done').classList.remove('hidden');
    document.getElementById('auto-stats').innerHTML =
      `原始书签：<strong>${all.length}</strong> 个<br>` +
      `去除重复：<strong>${dupCount}</strong> 个<br>` +
      `整理完成：<strong>${unique.length}</strong> 个<br>` +
      `📁 创建 14 个主文件夹 + 子文件夹<br>` +
      `🔄 Chrome Sync 将自动同步到所有设备`;

  } catch (err) {
    addLog('❌ 错误：' + err.message);
    console.error(err);
  }
}

// ── Event wiring ──────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {

  // Initial render
  await renderAll();

  // Search
  const searchInput = document.getElementById('search-input');
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      state.searchQuery = searchInput.value.trim();
      const tree = await getTree();
      if (state.searchQuery) {
        renderSearch(state.searchQuery, tree);
      } else {
        const node = findNode(tree, state.currentFolderId);
        renderBreadcrumb(state.currentFolderId, tree);
        renderGrid(node ? node.children || [] : []);
      }
    }, 200);
  });

  // New folder
  document.getElementById('btn-new-folder').addEventListener('click', async () => {
    const name = await showModal('新建文件夹', '新文件夹');
    if (!name) return;
    await chrome.bookmarks.create({ parentId: state.currentFolderId, title: name });
    toast('📁 已创建：' + name);
    renderAll();
  });

  // Sort
  document.getElementById('btn-sort').addEventListener('click', sortCurrent);

  // Dupes
  document.getElementById('btn-dupes').addEventListener('click', showDupes);
  document.getElementById('dupes-close').addEventListener('click', () => {
    document.getElementById('dupes-overlay').classList.add('hidden');
  });

  // Auto classify
  document.getElementById('btn-auto').addEventListener('click', () => {
    document.getElementById('auto-confirm').classList.remove('hidden');
    document.getElementById('auto-progress').classList.add('hidden');
    document.getElementById('auto-done').classList.add('hidden');
    document.getElementById('auto-overlay').classList.remove('hidden');
  });
  document.getElementById('auto-cancel').addEventListener('click', () => {
    document.getElementById('auto-overlay').classList.add('hidden');
  });
  document.getElementById('auto-go').addEventListener('click', runAutoClassify);
  document.getElementById('auto-finish').addEventListener('click', async () => {
    document.getElementById('auto-overlay').classList.add('hidden');
    state.currentFolderId = '1';
    await renderAll();
  });

  // Context menu actions
  document.getElementById('ctx-menu').querySelectorAll('.ctx-item').forEach(item => {
    item.addEventListener('click', async () => {
      hideCtx();
      const tgt = state.ctxTarget;
      if (!tgt) return;

      if (item.dataset.action === 'open') {
        chrome.tabs.create({ url: tgt.url });

      } else if (item.dataset.action === 'rename') {
        const newName = await showModal('重命名', tgt.title);
        if (newName === null) return;
        await chrome.bookmarks.update(tgt.id, { title: newName });
        toast('✅ 已重命名');
        renderAll();

      } else if (item.dataset.action === 'delete') {
        try {
          await chrome.bookmarks.removeTree(tgt.id);
        } catch {
          await chrome.bookmarks.remove(tgt.id);
        }
        toast('🗑️ 已删除');
        renderAll();
      }
    });
  });

  // Close context menu on outside click
  document.addEventListener('click', hideCtx);
  document.addEventListener('contextmenu', () => {}, true);

  // Close modal on overlay click
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) document.getElementById('modal-overlay').classList.add('hidden');
  });
});
