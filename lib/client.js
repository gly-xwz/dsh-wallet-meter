/* dsh-wallet-meter client half: the sidebar wallet capsule + floating window.
 * Loaded through the client module loader (CJS wrapper). The loader id MUST
 * equal the package name: client-modules verifies the boot graph row id
 * (the package name) against the id registered via __ModuleLoader__.load. */
window.__ModuleLoader__.load({
  id: 'dsh-wallet-meter',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    var React = require('react')
    var useLayoutEffect = React.useLayoutEffect || React.useEffect

    var POLL_MS = 15000
    var SNAPSHOT_URL = '/api/wallet-meter/snapshot'
    var REFRESH_URL = '/api/wallet-meter/refresh'
    var MODE_KEY = 'dswm-float-mode'
    var POS_KEY = 'dswm-float-pos'

    var css = [
      '.dswm_cap{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border:1px solid var(--dsw-alias-brand-primary,#4aa3ff);border-radius:999px;background:transparent;color:var(--dsw-alias-label-primary,#1f2328);font-size:12px;font-weight:600;line-height:1;cursor:pointer;white-space:nowrap}',
      '.dswm_cap:hover{background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.06))}',
      '.dswm_panel{position:fixed;z-index:60;width:min(300px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;border:1px solid var(--dsw-alias-border-l2,#d0d7de);background:var(--dsw-alias-bg-overlay,#ffffff);color:var(--dsw-alias-label-primary,#1f2328);border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.25);padding:10px 12px;font-size:12px;display:flex;flex-direction:column;gap:6px}',
      '.dswm_row{display:flex;justify-content:space-between;align-items:center;gap:10px}',
      '.dswm_row>span:last-child{text-align:right;overflow-wrap:anywhere}',
      '.dswm_title{font-weight:600;opacity:.9}',
      '.dswm_muted{color:var(--dsw-alias-label-secondary,#6b7280)}',
      '.dswm_divider{border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));margin-top:2px;padding-top:6px}',
      '.dswm_btn{border:1px solid var(--dsw-alias-border-l2,#d0d7de);background:transparent;color:var(--dsw-alias-label-primary,#1f2328);border-radius:5px;padding:3px 8px;font-size:12px;cursor:pointer}',
      '.dswm_btn:hover{background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.06))}',
      '.dswm_float{position:fixed;z-index:80;min-width:260px;max-width:300px;border:1px solid var(--dsw-alias-border-l2,#d0d7de);background:var(--dsw-alias-bg-overlay,#ffffff);color:var(--dsw-alias-label-primary,#1f2328);border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.2);padding:10px 12px;font-size:12px;display:flex;flex-direction:column;gap:6px;user-select:none}',
      '.dswm_floatHeader{display:flex;align-items:center;justify-content:space-between;cursor:move;font-weight:600;opacity:.9;touch-action:none;margin-bottom:2px}',
      '.dswm_floatBtn{border:1px solid var(--dsw-alias-border-l2,#d0d7de);background:transparent;color:inherit;border-radius:5px;width:22px;height:20px;font-size:12px;line-height:1;cursor:pointer;padding:0}'
    ].join('')
    if (typeof document !== 'undefined' && document.querySelector('style[data-plugin="dsh-wallet-meter"]') === null) {
      var tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-wallet-meter'
      tag.textContent = css
      document.head.appendChild(tag)
    }

    function readMode() {
      try { return window.localStorage.getItem(MODE_KEY) === 'float' ? 'float' : 'chip' } catch (e) { return 'chip' }
    }
    function readPos() {
      try {
        var raw = window.localStorage.getItem(POS_KEY)
        if (raw === null) return null
        var parts = raw.split(',')
        var x = Number.parseFloat(parts[0]); var y = Number.parseFloat(parts[1])
        if (Number.isFinite(x) && Number.isFinite(y)) return { x: x, y: y }
      } catch (e) { /* ignore */ }
      return null
    }
    function writeMode(mode) {
      try { window.localStorage.setItem(MODE_KEY, mode) } catch (e) { /* ignore */ }
    }
    function writePos(pos) {
      try { window.localStorage.setItem(POS_KEY, pos.x + ',' + pos.y) } catch (e) { /* ignore */ }
    }

    var store = { data: null, mode: readMode(), pos: readPos(), listeners: new Set() }
    function emit() {
      for (var _i = 0, _a = Array.from(store.listeners); _i < _a.length; _i++) { try { _a[_i]() } catch (e) { /* ignore */ } }
    }
    function setMode(mode) {
      if (store.mode === mode) return
      store.mode = mode
      writeMode(mode)
      emit()
    }
    function setPos(pos) {
      store.pos = pos
      writePos(pos)
      emit()
    }

    function useStore() {
      var _ = React.useState(0)[1]
      React.useEffect(function () {
        var fn = function () { _(function (t) { return t + 1 }) }
        store.listeners.add(fn)
        return function () { store.listeners.delete(fn) }
      }, [])
    }

    function fmtTokens(n) {
      n = typeof n === 'number' && Number.isFinite(n) ? n : 0
      if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M'
      if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K'
      return String(n)
    }
    function fmtCurrency(value, currency) {
      var number = typeof value === 'number' ? value : Number.parseFloat(value)
      if (!Number.isFinite(number)) return '--'
      var code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.toUpperCase()) ? currency.toUpperCase() : 'CNY'
      try {
        return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number)
      } catch (e) {
        return code + ' ' + number.toFixed(2)
      }
    }
    function balanceText(bal) {
      if (bal === null || bal === undefined) return '--'
      if (bal.total === null || bal.total === undefined) return '--'
      return fmtCurrency(bal.total, bal.currency)
    }

    function applySnapshot(json) {
      if (json !== null && typeof json === 'object' && json.ok === true) {
        store.data = json
        emit()
      }
    }
    function poll() {
      fetch(SNAPSHOT_URL).then(function (resp) { return resp.json() }).then(applySnapshot).catch(function () { /* ignore */ })
    }
    function onRefresh() {
      fetch(REFRESH_URL, { method: 'POST' }).then(function (resp) { return resp.json() }).then(applySnapshot).catch(function () { /* ignore */ })
    }

    function tokenLine(key, tokens) {
      var t = tokens || {}
      return React.createElement('div', { key: key, className: 'dswm_row' },
        React.createElement('span', { className: 'dswm_muted' }, '输入 / 缓存读 / 输出'),
        React.createElement('span', null, fmtTokens(t.input) + ' / ' + fmtTokens(t.cacheRead) + ' / ' + fmtTokens(t.output)))
    }
    function tokenModelLine(key, model, counters) {
      var c = counters || {}
      return React.createElement('div', { key: key, className: 'dswm_row' },
        React.createElement('span', { className: 'dswm_muted', style: { maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, String(model)),
        React.createElement('span', null, '入 ' + fmtTokens(c.input) + ' · 缓 ' + fmtTokens(c.cacheRead) + ' · 出 ' + fmtTokens(c.output)))
    }

    function DetailBody(opts) {
      opts = opts || {}
      var data = store.data || {}
      var bal = data.balance || {}
      var official = data.official || {}
      var third = data.third || {}
      var rows = []

      rows.push(React.createElement('div', { key: 't-bal', className: 'dswm_title' }, '余额'))
      if (bal.available === true && Array.isArray(bal.balances) && bal.balances.length > 0) {
        bal.balances.forEach(function (info, index) {
          rows.push(React.createElement('div', { key: 'bal-' + index, className: 'dswm_row' },
            React.createElement('span', { className: 'dswm_muted' }, '余额 (' + info.currency + ')'),
            React.createElement('span', null, fmtCurrency(info.total_balance, info.currency) + '（充值 ' + fmtCurrency(info.topped_up_balance, info.currency) + ' / 赠送 ' + fmtCurrency(info.granted_balance, info.currency) + '）')))
        })
      } else {
        rows.push(React.createElement('div', { key: 'bal-none', className: 'dswm_row dswm_muted' }, React.createElement('span', null, bal.error || '余额查询中…')))
      }

      rows.push(React.createElement('div', { key: 'd1', className: 'dswm_divider' }))
      rows.push(React.createElement('div', { key: 't-off', className: 'dswm_title' }, '官方 token'))
      rows.push(tokenLine('off-total', official.tokens))
      var officialModels = official.models || {}
      Object.keys(officialModels).forEach(function (model) { rows.push(tokenModelLine('off-' + model, model, officialModels[model])) })

      rows.push(React.createElement('div', { key: 'd2', className: 'dswm_divider' }))
      rows.push(React.createElement('div', { key: 't-third', className: 'dswm_title' }, '三方 token'))
      rows.push(tokenLine('third-total', third.tokens))
      var thirdModels = third.models || {}
      Object.keys(thirdModels).forEach(function (model) { rows.push(tokenModelLine('third-' + model, model, thirdModels[model])) })

      rows.push(React.createElement('div', { key: 'd3', className: 'dswm_divider' }))
      rows.push(React.createElement('div', { key: 't-sess', className: 'dswm_title' }, '会话用量（按总量排序）'))
      var sessionList = Array.isArray(data.sessions) ? data.sessions : []
      if (sessionList.length === 0) {
        rows.push(React.createElement('div', { key: 'sess-none', className: 'dswm_row dswm_muted' }, React.createElement('span', null, '暂无记录，发送一条消息后出现')))
      } else {
        sessionList.forEach(function (s, index) {
          var offTotal = s.official ? s.official.input + s.official.output : 0
          var thirdTotal = s.third ? s.third.input + s.third.output : 0
          rows.push(React.createElement('div', { key: 'sess-' + index, className: 'dswm_row' },
            React.createElement('span', { className: 'dswm_muted', style: { maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, String(s.sessionId)),
            React.createElement('span', null, '官 ' + fmtTokens(offTotal) + ' · 三方 ' + fmtTokens(thirdTotal))))
        })
      }

      rows.push(React.createElement('div', { key: 'd4', className: 'dswm_divider' }))
      rows.push(React.createElement('div', { key: 'actions', className: 'dswm_row' },
        React.createElement('button', { key: 'refresh', type: 'button', className: 'dswm_btn', onClick: onRefresh }, '刷新余额'),
        opts.floatButton === true
          ? React.createElement('button', { key: 'float', type: 'button', className: 'dswm_btn', onClick: function () { setMode('float') } }, '◳ 浮动')
          : React.createElement('button', { key: 'restore', type: 'button', className: 'dswm_btn', onClick: function () { setMode('chip') } }, '◱ 收回')))
      return rows
    }

    function WalletCapsule(props) {
      useStore()
      var _a = React.useState(false), panelOpen = _a[0], setPanelOpen = _a[1]
      var buttonRef = React.useRef(null)
      var panelRef = React.useRef(null)

      React.useEffect(function () {
        var alive = true
        function tick() {
          fetch(SNAPSHOT_URL).then(function (resp) { return resp.json() }).then(function (json) {
            if (!alive) return
            applySnapshot(json)
          }).catch(function () { /* ignore */ })
        }
        tick()
        var timer = setInterval(tick, POLL_MS)
        return function () { alive = false; clearInterval(timer) }
      }, [])

      React.useEffect(function () {
        if (!panelOpen) return
        function onDocDown(event) {
          var t = event.target
          if (buttonRef.current !== null && buttonRef.current.contains(t)) return
          if (panelRef.current !== null && panelRef.current.contains(t)) return
          setPanelOpen(false)
        }
        document.addEventListener('pointerdown', onDocDown)
        return function () { document.removeEventListener('pointerdown', onDocDown) }
      }, [panelOpen])

      React.useEffect(function () {
        if (!panelOpen) return
        var node = panelRef.current
        var anchor = buttonRef.current
        if (node === null || anchor === null) return
        function place() {
          var rect = anchor.getBoundingClientRect()
          var pRect = node.getBoundingClientRect()
          var margin = 8
          var gap = 6
          var left = Math.max(margin, Math.min(rect.right - pRect.width, window.innerWidth - pRect.width - margin))
          var top = rect.top - pRect.height - gap
          if (top < margin) top = rect.bottom + gap
          node.style.left = left + 'px'
          node.style.top = top + 'px'
        }
        place()
        window.addEventListener('resize', place)
        return function () { window.removeEventListener('resize', place) }
      }, [panelOpen, store.data])

      if (store.mode === 'float') return null

      var wide = props.wide === true
      var data = store.data || {}
      var bal = data.balance || {}
      var official = data.official || {}
      var third = data.third || {}
      var offTotal = official.tokens ? official.tokens.input + official.tokens.output : 0
      var thirdTotal = third.tokens ? third.tokens.input + third.tokens.output : 0
      var label = wide
        ? balanceText(bal) + ' · 官 ' + fmtTokens(offTotal) + ' | 三方 ' + fmtTokens(thirdTotal)
        : balanceText(bal)

      var capsule = React.createElement('button', {
        ref: buttonRef,
        type: 'button',
        className: 'dswm_cap',
        title: '余额与 token 用量 · 点击查看明细',
        'aria-label': '钱包',
        onClick: function () { setPanelOpen(function (v) { return !v }) }
      }, label)

      if (!panelOpen) return capsule
      var panel = React.createElement('div', {
        ref: panelRef,
        className: 'dswm_panel',
        role: 'dialog',
        'aria-label': '钱包明细',
        onClick: function (e) { e.stopPropagation() }
      }, DetailBody({ floatButton: true }))
      return React.createElement(React.Fragment, null, capsule, panel)
    }

    function WalletFloat() {
      useStore()
      var dragRef = React.useRef(null)
      var floatRef = React.useRef(null)
      var didDragRef = React.useRef(false)
      var _a = React.useState(null), pos = _a[0], setLocalPos = _a[1]

      React.useEffect(function () {
        if (store.mode !== 'float') return
        if (store.pos !== null && store.pos !== undefined) return
        store.pos = { x: Math.max(4, window.innerWidth - 316), y: 80 }
        writePos(store.pos)
        emit()
      }, [])

      useLayoutEffect(function () {
        var node = floatRef.current
        if (store.mode !== 'float' || node === null) return
        function fit() {
          var rect = node.getBoundingClientRect()
          var p = store.pos
          if (p === null || p === undefined) { p = { x: Math.max(4, window.innerWidth - rect.width - 16), y: 80 }; store.pos = p }
          var clamped = {
            x: Math.max(4, Math.min(window.innerWidth - rect.width - 4, p.x)),
            y: Math.max(4, Math.min(window.innerHeight - rect.height - 4, p.y))
          }
          if (clamped.x !== p.x || clamped.y !== p.y) { store.pos = clamped; writePos(clamped); emit() }
          setLocalPos(clamped)
        }
        fit()
        window.addEventListener('resize', fit)
        return function () { window.removeEventListener('resize', fit) }
      }, [store.mode])

      React.useEffect(function () {
        function onMove(event) {
          var d = dragRef.current
          if (d === null || event.pointerId !== d.pointerId) return
          var x = Math.max(4, Math.min(window.innerWidth - d.w - 4, event.clientX - d.dx))
          var y = Math.max(4, Math.min(window.innerHeight - d.h - 4, event.clientY - d.dy))
          if (Math.abs(event.clientX - d.startX) > 3 || Math.abs(event.clientY - d.startY) > 3) didDragRef.current = true
          d.x = x
          d.y = y
          setLocalPos({ x: x, y: y })
        }
        function onUp(event) {
          var d = dragRef.current
          if (d === null || event.pointerId !== d.pointerId) return
          dragRef.current = null
          setPos({ x: d.x, y: d.y })
          if (d.node !== null && typeof d.node.releasePointerCapture === 'function') {
            try { d.node.releasePointerCapture(d.pointerId) } catch (e) { /* ignore */ }
          }
        }
        document.addEventListener('pointermove', onMove)
        document.addEventListener('pointerup', onUp)
        document.addEventListener('pointercancel', onUp)
        return function () {
          document.removeEventListener('pointermove', onMove)
          document.removeEventListener('pointerup', onUp)
          document.removeEventListener('pointercancel', onUp)
        }
      }, [])

      if (store.mode !== 'float') return null

      function onFloatDown(event) {
        if (event.pointerType !== 'touch' && event.button !== 0) return
        var node = floatRef.current
        if (node === null) return
        var target = event.target
        if (target !== node && target !== null && typeof target.closest === 'function' && target.closest('button,input,a') !== null) return
        var rect = node.getBoundingClientRect()
        dragRef.current = { pointerId: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, startX: event.clientX, startY: event.clientY, x: rect.left, y: rect.top, w: rect.width, h: rect.height, node: node }
        didDragRef.current = false
        if (typeof node.setPointerCapture === 'function') {
          try { node.setPointerCapture(event.pointerId) } catch (e) { /* ignore */ }
        }
        event.preventDefault()
      }

      var p = pos !== null ? pos : (store.pos !== null && store.pos !== undefined ? store.pos : { x: 80, y: 80 })
      return React.createElement('div', {
        ref: floatRef,
        className: 'dswm_float',
        style: { left: p.x + 'px', top: p.y + 'px' },
        role: 'dialog',
        'aria-label': '钱包浮动窗',
        onPointerDown: onFloatDown
      },
        React.createElement('div', { className: 'dswm_floatHeader' },
          React.createElement('span', null, '钱包'),
          React.createElement('button', { type: 'button', className: 'dswm_floatBtn', title: '收回侧边栏', onClick: function (e) { e.stopPropagation(); setMode('chip') } }, '×')),
        DetailBody({ floatButton: false }))
    }

    var inject = ['slots']

    function apply(ctx) {
      ctx.effect(function () {
        return ctx.slots.inject('sidebar.footer.action', function () {
          return ctx.slots.register({ name: 'sidebar.footer.action', id: 'wallet-meter', order: 10, label: '钱包' }, WalletCapsule)
        })
      }, 'dsh-wallet-meter: capsule')
      ctx.effect(function () {
        return ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({ name: 'shell.overlay', id: 'wallet-meter-float', order: 10, label: '钱包浮动' }, WalletFloat)
        })
      }, 'dsh-wallet-meter: float')
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  }
})
