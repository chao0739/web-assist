// The setup page, served by setup-server.ts on 127.0.0.1. Kept as a string so
// that tsc (dist/) and esbuild (bundle/) both ship it without copying assets.
// Inside the page: no backticks and no "${", and every value from the server is
// inserted with textContent / value, never as HTML.

export const SETUP_PAGE = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web Assist 设置</title>
<style>
  :root {
    --bg: #f4f6f3; --card: #ffffff; --text: #1c2420; --muted: #5d6b63; --line: #dde3dd;
    --accent: #1f7a4d; --accent-text: #ffffff; --accent-soft: #e6f3ec;
    --warn: #9a5b00; --warn-soft: #fff4dc; --err: #b3261e; --err-soft: #fdecea;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #121614; --card: #1b211e; --text: #e7ece8; --muted: #9aa8a0; --line: #2d3732;
      --accent: #4cc38a; --accent-text: #0c1a13; --accent-soft: #1d3329;
      --warn: #f0c060; --warn-soft: #33290f; --err: #ff8a80; --err-soft: #3a1a18;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.6 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  main { max-width: 720px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  .lead { color: var(--muted); margin: 0 0 24px; }
  .steps { display: flex; gap: 8px; list-style: none; padding: 0; margin: 0 0 20px; }
  .steps li {
    flex: 1; padding: 8px 12px; border-radius: 8px; background: var(--card);
    border: 1px solid var(--line); color: var(--muted); font-size: 14px;
  }
  .steps li.on { border-color: var(--accent); color: var(--text); background: var(--accent-soft); font-weight: 600; }
  .steps li.past { color: var(--accent); }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 20px; margin-bottom: 16px; }
  .card h2 { font-size: 17px; margin: 0 0 4px; }
  .hint { color: var(--muted); font-size: 13px; margin: 0 0 14px; }
  .row { display: grid; grid-template-columns: 120px 1fr; gap: 12px; align-items: center; padding: 8px 0; }
  .row + .row { border-top: 1px solid var(--line); }
  .row > label, .row > .name { font-weight: 600; }
  .fields { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
  .fields label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); }
  input[type=number], select, textarea {
    font: inherit; color: var(--text); background: var(--bg);
    border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px;
  }
  input[type=url] { font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; width: 280px; max-width: 100%; }
  #custom-hint { flex-basis: 100%; margin: 4px 0 0; font-size: 13px; }
  input[type=number] { width: 84px; }
  select { min-width: 220px; }
  textarea { width: 100%; min-height: 96px; resize: vertical; display: block; }
  input:focus, select:focus, textarea:focus, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .section + .section { margin-top: 14px; }
  .section label { display: block; font-weight: 600; margin-bottom: 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 4px; }
  button {
    font: inherit; font-weight: 600; cursor: pointer; border-radius: 8px; padding: 9px 18px;
    border: 1px solid var(--line); background: var(--card); color: var(--text);
  }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  button:disabled { opacity: .55; cursor: default; }
  .file { color: var(--muted); font-size: 13px; word-break: break-all; }
  .box { border-radius: 8px; padding: 10px 14px; margin: 0 0 14px; }
  .box ul { margin: 4px 0 0; padding-left: 20px; }
  .box.err { background: var(--err-soft); color: var(--err); }
  .box.warn { background: var(--warn-soft); color: var(--warn); }
  .box.ok { background: var(--accent-soft); color: var(--text); }
  ol.todo { margin: 8px 0 16px; padding-left: 22px; }
  ol.todo li { margin: 4px 0; }
  .spin {
    display: inline-block; width: 16px; height: 16px; vertical-align: -3px; margin-right: 8px;
    border: 2px solid var(--line); border-top-color: var(--accent); border-radius: 50%; animation: spin 1s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
  @media (max-width: 560px) { .row { grid-template-columns: 1fr; gap: 4px; } }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main>
  <h1>Web Assist 设置</h1>
  <p class="lead">让 agent 帮你选品、加购物车。它不会结账；账号密码只在商店自己的网站里输入，本软件看不到。</p>

  <ol class="steps" aria-label="设置步骤">
    <li id="step1">1 填写偏好</li>
    <li id="step2">2 登录商店</li>
    <li id="step3">3 完成</li>
  </ol>

  <div id="fatal" class="box err" role="alert" hidden></div>

  <form id="view-form" hidden novalidate>
    <div id="notes" class="box warn" hidden></div>
    <div class="card">
      <h2>基本</h2>
      <p class="hint">程序按这几项计算采购量、控制预算。预算上限是硬限制，超过就不会再加购。</p>
      <div class="row">
        <label for="storeUrl">商店</label>
        <div class="fields">
          <select id="storeUrl"></select>
          <input type="url" id="customUrl" placeholder="https://www.example.com" aria-label="购物网站首页地址" hidden>
          <div id="custom-hint" class="box warn" hidden>
            手动填写的网站可以保存偏好、也可以登录，但 agent 暂时还不能在上面搜索商品和加购。
            目前能自动选品的只有：<span id="supported-names"></span>。
          </div>
        </div>
      </div>
      <div class="row">
        <span class="name">人数</span>
        <div class="fields">
          <label>成年人 <input type="number" id="adults" min="1" max="12" step="1" required></label>
          <label>孩子 <input type="number" id="children" min="0" max="12" step="1"></label>
        </div>
      </div>
      <div class="row">
        <span class="name">每周预算（欧）</span>
        <div class="fields">
          <label>上限 <input type="number" id="budgetMax" min="10" max="2000" step="1" required></label>
          <label>目标 <input type="number" id="budgetTarget" min="10" max="2000" step="1" placeholder="可不填"></label>
          <label>下限 <input type="number" id="budgetMin" min="10" max="2000" step="1" placeholder="可不填"></label>
        </div>
      </div>
      <div class="row">
        <span class="name">带饭</span>
        <div class="fields">
          <label>每周 <input type="number" id="lunchDays" min="0" max="7" step="1"> 天</label>
          <label id="lunchPeopleWrap"><input type="number" id="lunchPeople" min="1" max="12" step="1"> 个人带</label>
          <span class="hint" style="margin:0">不带饭就填 0 天</span>
        </div>
      </div>
      <div class="row">
        <label for="homeMeals">在家正餐</label>
        <div class="fields">
          <label>每周 <input type="number" id="homeMeals" min="0" max="21" step="1" required> 顿</label>
          <span class="hint" style="margin:0">在家做的午餐 + 晚餐，不含带饭</span>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>其他偏好</h2>
      <p class="hint">用自然语言随便写，写多写少都行，agent 会原样阅读并遵守。以后想改，可以再打开这个页面或直接改偏好文件。</p>
      <div id="sections"></div>
    </div>

    <div id="form-errors" class="box err" role="alert" hidden></div>
    <div class="actions">
      <button type="submit" class="primary" id="save">保存，下一步登录商店</button>
      <span class="file" id="file"></span>
    </div>
  </form>

  <div id="view-login" class="card" hidden>
    <h2><span class="spin"></span>已打开一个 Chrome 窗口，请在那里登录</h2>
    <ol class="todo">
      <li>在弹出的 Chrome 窗口里登录 <b class="store-name"></b>。</li>
      <li>选好门店和取货 / 配送方式。</li>
      <li>关掉那个 Chrome 窗口。这个页面会自动继续。</li>
    </ol>
    <p class="hint">登录状态保存在本机的 Web Assist 专用浏览器配置里，agent 和本软件都看不到你的密码。</p>
  </div>

  <div id="view-checking" class="card" hidden>
    <h2><span class="spin"></span>正在确认登录状态…</h2>
    <p class="hint">程序正在后台打开商店网站读取登录和门店信息，通常十几秒。</p>
  </div>

  <div id="view-done" class="card" hidden>
    <h2 id="done-title"></h2>
    <div id="done-box" class="box"></div>
    <p id="done-next"></p>
    <div class="actions">
      <button type="button" class="primary" id="finish">完成</button>
      <button type="button" class="primary" id="relogin">打开登录窗口</button>
      <button type="button" id="recheck">重新检查</button>
      <button type="button" id="edit">修改偏好</button>
    </div>
  </div>

  <div id="view-closed" class="card" hidden>
    <h2>设置完成</h2>
    <p id="closed-text">可以关掉这个页面了。回到 agent，说「帮我完成本周买菜」。</p>
  </div>
</main>

<script>
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var views = ['form', 'login', 'checking', 'done', 'closed'];
  var numberIds = ['adults', 'children', 'budgetMax', 'budgetTarget', 'budgetMin', 'lunchDays', 'lunchPeople', 'homeMeals'];
  var current = '';
  var formLoaded = false;
  var timer = null;
  var stopped = false;

  function api(path, body) {
    var opts = body === undefined
      ? { method: 'GET', cache: 'no-store' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    return fetch('api/' + path, opts).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok && !data.error) data.error = '请求失败（' + r.status + '）';
        return data;
      });
    });
  }

  function fatal(message) {
    $('fatal').textContent = message;
    $('fatal').hidden = false;
  }

  function list(box, title, items) {
    box.textContent = '';
    if (!items || !items.length) { box.hidden = true; return; }
    if (title) box.appendChild(document.createTextNode(title));
    var ul = document.createElement('ul');
    items.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      ul.appendChild(li);
    });
    box.appendChild(ul);
    box.hidden = false;
  }

  // step: 1 preferences, 2 login, 3 done, 4 everything finished
  function show(view, step) {
    [1, 2, 3].forEach(function (n) {
      $('step' + n).className = n === step ? 'on' : n < step ? 'past' : '';
      if (n === step) $('step' + n).setAttribute('aria-current', 'step');
      else $('step' + n).removeAttribute('aria-current');
    });
    if (view === current) return;
    current = view;
    views.forEach(function (v) { $('view-' + v).hidden = v !== view; });
    window.scrollTo(0, 0);
  }

  function syncLunch() {
    $('lunchPeopleWrap').hidden = !(Number($('lunchDays').value) > 0);
  }

  function fillForm(state) {
    var f = state.form;
    var sel = $('storeUrl');
    sel.textContent = '';
    state.stores.forEach(function (s) {
      var o = document.createElement('option');
      o.value = s.url;
      o.textContent = s.name + '（' + s.host + '）';
      sel.appendChild(o);
    });
    var other = document.createElement('option');
    other.value = '';
    other.textContent = '其他网站（手动填写）';
    sel.appendChild(other);
    var listed = state.stores.some(function (s) { return s.url === f.storeUrl; });
    sel.value = listed ? f.storeUrl : '';
    $('customUrl').value = listed ? '' : f.storeUrl;
    $('supported-names').textContent = state.stores.map(function (s) { return s.name; }).join('、');
    numberIds.forEach(function (id) { $(id).value = f[id] === null || f[id] === undefined ? '' : f[id]; });
    syncLunch();
    var wrap = $('sections');
    wrap.textContent = '';
    f.sections.forEach(function (s, i) {
      var div = document.createElement('div');
      div.className = 'section';
      var label = document.createElement('label');
      label.textContent = s.title;
      label.htmlFor = 'section-' + i;
      var ta = document.createElement('textarea');
      ta.id = 'section-' + i;
      ta.dataset.title = s.title;
      ta.value = s.body;
      ta.rows = Math.min(12, Math.max(3, s.body.split('\n').length + 1));
      div.appendChild(label);
      div.appendChild(ta);
      wrap.appendChild(div);
    });
    $('file').textContent = (state.existing ? '将更新 ' : '将保存到 ') + state.file;
    list($('notes'), '', state.notes);
    syncStore();
    formLoaded = true;
  }

  function customStore() {
    return $('storeUrl').value === '';
  }

  function storeName() {
    if (customStore()) return $('customUrl').value.trim() || '购物网站';
    var sel = $('storeUrl');
    var o = sel.options[sel.selectedIndex];
    return o ? o.textContent : '购物网站';
  }

  function syncStore() {
    $('customUrl').hidden = !customStore();
    $('custom-hint').hidden = !customStore();
    var names = document.querySelectorAll('.store-name');
    for (var i = 0; i < names.length; i++) names[i].textContent = storeName();
  }

  function readForm() {
    var data = { storeUrl: customStore() ? $('customUrl').value.trim() : $('storeUrl').value, sections: [] };
    numberIds.forEach(function (id) {
      var v = $(id).value.trim();
      data[id] = v === '' ? null : Number(v);
    });
    var areas = $('sections').querySelectorAll('textarea');
    for (var i = 0; i < areas.length; i++) data.sections.push({ title: areas[i].dataset.title, body: areas[i].value });
    return data;
  }

  function loadForm() {
    return api('form').then(function (state) {
      if (state.error) { fatal(state.error); return; }
      fillForm(state);
    });
  }

  function render(s) {
    if (s.error) { fatal(s.error); return; }
    if (s.phase === 'form') {
      if (!formLoaded) { loadForm().then(function () { show('form', 1); }); return; }
      show('form', 1);
      return;
    }
    if (s.phase === 'login' || s.phase === 'checking') { show(s.phase, 2); return; }
    var ready = s.ready === true;
    // a hand-typed store without an adapter: saved and logged in to, but its status cannot be read
    var manual = s.unsupported === true;
    $('done-title').textContent = ready ? '设置完成' : manual ? '偏好已保存' : '还差一步：登录商店';
    $('done-box').className = 'box ' + (ready ? 'ok' : 'warn');
    $('done-box').textContent = ready ? s.summary : (s.problem || '还没有登录，或者还没选门店。');
    $('done-next').textContent = ready
      ? '回到 agent，说「帮我完成本周买菜」。agent 只会把商品加进购物车，检查、选取货时间和付款由你自己完成。'
      : manual
        ? '你在登录窗口里的登录状态已保存在本机。等这家网站有了适配器，agent 才能在上面选品；现在想用的话，可以点「修改偏好」换成已支持的商店。'
        : '点「打开登录窗口」，在弹出的 Chrome 里登录并选好门店，然后关掉那个窗口。';
    $('closed-text').textContent = manual
      ? '可以关掉这个页面了。偏好和登录状态都已保存在本机。'
      : '可以关掉这个页面了。回到 agent，说「帮我完成本周买菜」。';
    $('finish').hidden = !ready && !manual;
    $('relogin').hidden = ready;
    $('relogin').className = manual ? '' : 'primary';
    $('relogin').textContent = manual ? '重新打开登录窗口' : '打开登录窗口';
    $('recheck').hidden = manual;
    show('done', ready || manual ? 3 : 2);
  }

  function poll() {
    if (stopped) return;
    api('state').then(render).catch(function () {
      // The setup program has exited (finished, or timed out after the page was left idle).
      if (!stopped && current !== 'closed') fatal('设置程序已经退出。需要的话请让 agent 重新运行 web-assist setup。');
      stopped = true;
    }).then(function () {
      if (stopped) return;
      timer = setTimeout(poll, current === 'login' || current === 'checking' ? 1500 : 5000);
    });
  }

  function act(path, button) {
    if (button) button.disabled = true;
    return api(path, {}).then(render).catch(function (e) { fatal(String(e)); }).then(function () {
      if (button) button.disabled = false;
    });
  }

  $('lunchDays').addEventListener('input', syncLunch);
  $('storeUrl').addEventListener('change', function () {
    syncStore();
    if (customStore()) $('customUrl').focus();
  });
  $('customUrl').addEventListener('input', syncStore);

  $('view-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('save');
    btn.disabled = true;
    list($('form-errors'), '', []);
    api('save', readForm()).then(function (r) {
      if (!r.ok) {
        list($('form-errors'), '请先改一下这几处：', r.errors || [r.error || '保存失败']);
        $('form-errors').scrollIntoView({ block: 'center' });
        return;
      }
      return api('login', {}).then(render);
    }).catch(function (e) { fatal(String(e)); }).then(function () { btn.disabled = false; });
  });

  $('relogin').addEventListener('click', function () { act('login', $('relogin')); });
  $('recheck').addEventListener('click', function () { act('check', $('recheck')); });
  $('edit').addEventListener('click', function () {
    formLoaded = false;
    act('edit', $('edit'));
  });
  $('finish').addEventListener('click', function () {
    stopped = true;
    clearTimeout(timer);
    show('closed', 4);
    api('finish', {}).catch(function () {});
  });

  poll();
})();
</script>
</body>
</html>
`;
