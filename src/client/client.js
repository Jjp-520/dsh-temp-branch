// dsh-temp-chat 前端（经典脚本，React 由宿主提供）
//
// 形态参照官方 dsh-client-ui-subagent 的 sidebar-chat：
//   资源 dsh-resource://tempchat/session/<id>?parent=<pid>
//   → 右栏 tab 类型（patterns 匹配该资源）
//   → tab 正文用 SessionProvider 包住会话，渲染 conversation.content（embedded）
// 这样浮窗里就是**真正的对话界面**（消息流、输入框、工具卡片、审批），不用自己重写。
;(function () {
  var PLUGIN = 'dsh-temp-chat'
  var API_PREFIX = '/api/temp-chat'
  // 地址按「父会话」固定：同一个主对话永远只有同一个浮窗标签，
  // 位置由 DSH 自己的布局保存，不需要我们反复设置矩形
  var ADDRESS = 'dsh-resource://tempchat/parent/'
  var CONVERSATION_SLOT = 'tempchat.conversation'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      // ── 浮窗矩形（与 src/client/rect.js 同一套逻辑，那边有单测）────────
      var DEFAULT_RECT = { x: 120, y: 110, w: 560, h: 660 }
      var MIN_W = 200
      var MIN_H = 150

      function rectKey(parentSessionId) {
        return 'tempChat.rect.' + parentSessionId
      }

      function rectNum(value, fallback) {
        return typeof value === 'number' && isFinite(value) ? value : fallback
      }

      function rectSize(value, fallback) {
        return typeof value === 'number' && isFinite(value) && value > 0 ? value : fallback
      }

      function clampRect(rect, viewport) {
        var vw = rectNum(viewport && viewport.w, 1280)
        var vh = rectNum(viewport && viewport.h, 800)
        var source = rect && typeof rect === 'object' ? rect : DEFAULT_RECT
        var w = Math.min(Math.max(rectSize(source.w, DEFAULT_RECT.w), Math.min(MIN_W, vw)), vw)
        var h = Math.min(Math.max(rectSize(source.h, DEFAULT_RECT.h), Math.min(MIN_H, vh)), vh)
        var x = Math.min(Math.max(rectNum(source.x, DEFAULT_RECT.x), 0), Math.max(vw - w, 0))
        var y = Math.min(Math.max(rectNum(source.y, DEFAULT_RECT.y), 0), Math.max(vh - h, 0))
        return { x: x, y: y, w: w, h: h }
      }

      function loadRect(parentSessionId) {
        try {
          var raw = window.localStorage.getItem(rectKey(parentSessionId))
          return raw ? JSON.parse(raw) : undefined
        } catch (_e) {
          return undefined
        }
      }

      function saveRect(parentSessionId, rect) {
        try {
          window.localStorage.setItem(rectKey(parentSessionId), JSON.stringify(rect))
        } catch (_e) {}
      }

      function viewportSize() {
        return { w: window.innerWidth || 1280, h: window.innerHeight || 800 }
      }

      // 我们自己只占面板的正文区，向上找到真正定位的那个浮层容器再量
      function findPanelAncestor(el) {
        var node = el
        while (node && node !== document.body) {
          try {
            var position = window.getComputedStyle(node).position
            if (position === 'fixed' || position === 'absolute') return node
          } catch (_e) {}
          node = node.parentElement
        }
        return null
      }

      function panelRect(el) {
        var node = findPanelAncestor(el) || el
        if (!node) return null
        var box = node.getBoundingClientRect()
        if (!box || box.width < 50 || box.height < 50) return null
        return {
          x: Math.round(box.left),
          y: Math.round(box.top),
          w: Math.round(box.width),
          h: Math.round(box.height),
        }
      }

      // 浮层由别的插件渲染，没有"设置矩形"的公开接口；
      // 尝试过直接写内联样式，但会和 dock kit 的重渲染打架（拖完变回默认大小），已放弃。

      // 同时写本地缓存与 host 文件：localStorage 按端口隔离，DSH 每次启动端口都变
      function pushRect(parentSessionId, rect) {
        saveRect(parentSessionId, rect)
        call('/rect/set', { parentSessionId: parentSessionId, rect: rect }).catch(function () {})
      }

      // 当前临时会话（每个父会话只允许一个），用订阅让按钮与面板同步刷新
      var activeState = { sessionId: null, parentSessionId: null, tabId: null, turns: 0 }
      var activeRoot = null // 浮动面板里我们的容器，关闭前用它读真实矩形
      var pendingRect = null // 本次打开希望浮窗落在哪
      var pendingParent = null
      var pluginCtx = null // 供常驻面板 retaining 会话使用
      var listeners = new Set()
      function setActive(patch) {
        activeState = Object.assign({}, activeState, patch)
        listeners.forEach(function (notify) { try { notify() } catch (_e) {} })
      }
      function useActive() {
        var pair = React.useState(0)
        var bump = pair[1]
        React.useEffect(function () {
          var notify = function () { bump(function (n) { return n + 1 }) }
          listeners.add(notify)
          return function () { listeners.delete(notify) }
        }, [])
        return activeState
      }

      // ── 资源地址 ──────────────────────────────────────────────────
      function tempAddress(parentSessionId) {
        return ADDRESS + encodeURIComponent(parentSessionId)
      }

      function parseAddress(value) {
        var url
        try { url = new URL(value) } catch (_e) { return undefined }
        if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'tempchat') return undefined
        var parts = url.pathname.split('/').filter(Boolean)
        if (parts.length !== 2 || parts[0] !== 'parent') return undefined
        try {
          return { parentSessionId: decodeURIComponent(parts[1]) }
        } catch (_e) { return undefined }
      }

      function untilAbort(signal) {
        if (signal.aborted) return Promise.resolve()
        return new Promise(function (resolve) {
          signal.addEventListener('abort', function () { resolve() }, { once: true })
        })
      }

      // ── RPC ───────────────────────────────────────────────────────
      function call(path, body) {
        return window.fetch(API_PREFIX + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        })
          .then(function (r) { return r.json() })
          .then(function (payload) {
            if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || '请求失败')
            return payload.value
          })
      }

      // ── 会话渲染（照搬官方 sidebar-chat 的三层）────────────────────
      function FixedChat(props) {
        return h(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
      }

      function ConversationPanel(props) {
        var session = props.useSession(function (v) { return v })
        var conversation = props.useConversation(function (v) { return v })
        var activeTargets = conversation && conversation.activeTargets ? conversation.activeTargets.size > 0 : false
        var activeNow = activeTargets || (!session.blank && !session.awaitingFirstTurn) || session.running
        var shellPhase = activeNow ? 'active' : session.promptAttempted ? 'engaging' : 'blank'
        var settling = shellPhase === 'blank' && session.openState === 'loading'
        var hero = shellPhase === 'blank' && session.openState === 'open'
        var phase = settling ? 'settling' : hero ? 'hero' : 'active'
        try {
          return props.renderFactorySlot('conversation.content', { variant: 'embedded', phase: phase, hero: hero }, {
            slots: { views: FixedChat },
          })
        } catch (error) {
          return h('div', {
            style: { padding: 12, fontSize: 12, color: 'crimson', whiteSpace: 'pre-wrap' },
          }, '临时对话渲染失败：' + (error && error.message))
        }
      }

      function SidebarTab(props) {
        var info = props.useTabInfo()
        var contentId = info && info.tab ? info.tab.contentId : null
        var parsed = parseAddress(String(contentId || ''))
        var parentSessionId = parsed && parsed.parentSessionId
        var hold = React.useRef({ sessionId: null, reference: null })
        var tick = React.useState(0)
        var bump = tick[1]

        // 轮询 host：这个父会话当前有没有活着的临时会话（面板本身常驻，只换里面的会话）
        React.useEffect(function () {
          if (!parentSessionId || !pluginCtx) return undefined
          var disposed = false
          var poll = function () {
            call('/current', { parentSessionId: parentSessionId }).then(function (value) {
              if (disposed) return
              var next = value && value.sessionId ? value.sessionId : null
              if (next === hold.current.sessionId) return
              if (hold.current.reference) {
                try { hold.current.reference.release() } catch (_e) {}
              }
              hold.current = { sessionId: next, reference: null }
              if (next) {
                try {
                  var reference = pluginCtx.sessions.retain(next, { source: 'tempChat' })
                  hold.current = { sessionId: next, reference: reference }
                } catch (error) {
                  console.warn('[temp-chat] retain failed', error)
                }
              }
              bump(function (n) { return n + 1 })
            }).catch(function () {})
          }
          poll()
          var timer = window.setInterval(poll, 900)
          return function () {
            disposed = true
            window.clearInterval(timer)
            if (hold.current.reference) {
              try { hold.current.reference.release() } catch (_e) {}
              hold.current = { sessionId: null, reference: null }
            }
          }
        }, [parentSessionId])

        var current = hold.current
        if (!current.reference) {
          return h('div', {
            style: { padding: 14, fontSize: 13, lineHeight: 1.8, opacity: 0.75 },
          }, '临时对话已结束。点会话头部的「临时」重新开始；这个面板会记住你的位置。')
        }
        return h('div', {
          style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' },
        }, h(props.SessionProvider, { session: current.reference },
          props.renderSlot(CONVERSATION_SLOT, {})))
      }

      // ── 会话头部按钮 ───────────────────────────────────────────────
      function TempButton(props) {
        var active = useActive()
        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]
        var statusState = React.useState({ ready: true, reason: null })
        var status = statusState[0]
        var setStatus = statusState[1]
        var mine = active.parentSessionId === props.sessionId || (!active.parentSessionId && !!active.sessionId)

        React.useEffect(function () {
          call('/status').then(setStatus).catch(function () {})
        }, [])

        function rollback(sessionId) {
          setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
          call('/close', { sessionId: sessionId }).catch(function () {})
        }

        function start() {
          setBusy(true)
          call('/open', { mode: 'fresh', parentSessionId: props.sessionId })
            .then(function (value) {
              setActive({
                sessionId: value.sessionId,
                parentSessionId: props.sessionId,
                turns: value.turns,
                tabId: null,
              })
              openWith(value.sessionId)
            })
            .catch(function (error) { window.alert('无法开启临时对话：' + error.message) })
            .then(function () { setBusy(false) })
        }

        function openWith(sessionId) {
          var address = tempAddress(props.sessionId)
          try {
            props.ctx.sidebarRight.openResource(address, { destination: 'float' })
          } catch (error) {
            rollback(sessionId)
            throw error
          }
          try {
            var tab = props.ctx.sidebarRight.active ? props.ctx.sidebarRight.active() : null
            if (tab && tab.kind === 'tempchat') setActive({ tabId: tab.id })
          } catch (_e) {}
        }

        function stop() {
          var sessionId = active.sessionId
          if (!sessionId) return
          setBusy(true)
          call('/close', { sessionId: sessionId })
            .then(function (result) {
              if (!result.closed) {
                window.alert('关闭未完全成功：' + (result.reason || '未知原因'))
                return
              }
              // 面板保留（位置靠它记住），只把里面的会话清掉
              setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
            })
            .catch(function (error) { window.alert(String(error.message)) })
            .then(function () { setBusy(false) })
        }

        return h('button', {
          type: 'button',
          className: 'dsh-temp-chat-btn',
          disabled: busy || !status.ready,
          title: status.ready
            ? (mine ? '关闭并丢弃这段临时对话' : '开一个不进侧栏、关闭即销毁的临时对话')
            : ('临时对话不可用：' + (status.reason || '未就绪')),
          onClick: function () { mine ? stop() : start() },
        }, status.ready ? (mine ? '关闭临时' : '临时') : '临时（不可用）')
      }

      // ── 注册 ──────────────────────────────────────────────────────
      function register(ctx) {
        pluginCtx = ctx
        // 页面刷新后旧的临时会话可能还在 host 里跑：启动即全部清掉（设计：刷新 = 关闭）
        call('/close-all', {}).then(function (result) {
          if (result && result.total) console.info('[temp-chat] closed orphans on load', result)
        }).catch(function () {})

        // 资源 + 右栏 tab：等服务就绪再注册（缺 inject 会静默不执行，这是第一版的坑）
        ctx.inject(['resources', 'sidebarRightTabs', 'sessions', 'slots', 'sidebarRight'], function (scope) {
          // 正文要 retain 会话：用这个已注入 sessions 的 scope，而不是根 ctx
          // （根 ctx 没声明 sessions，取属性会抛 "cannot get property ... without inject"）
          pluginCtx = scope
          try {
          scope.effect(function () {
            return scope.resources.register({
              protocol: 'tempchat',
              // 资源只承载"父会话是谁"；真正的临时会话由正文轮询 host 决定，
              // 这样面板可以常驻，位置由 DSH 的布局自己记住
              async *open(resourceAddress, options) {
                var parsed = parseAddress(resourceAddress)
                if (parsed === undefined) throw new Error('temp-chat: invalid address ' + resourceAddress)
                var signal = options.signal
                if (signal.aborted) return
                yield { ok: true, value: { parentSessionId: parsed.parentSessionId } }
                await untilAbort(signal)
              },
            })
          }, PLUGIN + ': resources')

          scope.effect(function () {
            var dispose = scope.sidebarRightTabs.register({
              id: PLUGIN,
              kind: 'tempchat',
              patterns: [ADDRESS + '**'],
              priority: 'builtin',
              canOpen: function (address) { return parseAddress(address) !== undefined },
              title: function () { return '临时对话' },
            })
            console.info('[temp-chat] tab type registered')
            return dispose
          }, PLUGIN + ': tab type')

          scope.effect(function () {
            return scope.slots.inject('sidebar.right.pane.tab', function () {
              var children = {}
              children[CONVERSATION_SLOT] = { kind: 'single', scope: 'session' }
              var disposers = []
              // 正文既可能按类型 id 查，也可能按 kind 查——两个都注册，命中哪个算哪个
              ;[PLUGIN, 'tempchat'].forEach(function (key) {
                try {
                  disposers.push(scope.slots.register({ name: 'sidebar.right.pane.tab', key: key, children: children }, SidebarTab))
                } catch (error) {
                  console.warn('[temp-chat] tab body key failed', key, error)
                }
              })
              return function () {
                disposers.forEach(function (dispose) { try { dispose() } catch (_e) {} })
              }
            })
          }, PLUGIN + ': tab body')

          scope.effect(function () {
            return scope.slots.inject(CONVERSATION_SLOT, function () {
              return scope.slots.register({ name: CONVERSATION_SLOT }, ConversationPanel)
            })
          }, PLUGIN + ': conversation slot')

          // 直接关掉 tab（而不是点我们的按钮）时，也要把 host 会话关掉
          scope.effect(function () {
            if (!scope.sidebarRight || typeof scope.sidebarRight.registerCloseHandler !== 'function') {
              return function () {}
            }
            return scope.sidebarRight.registerCloseHandler('tempchat', function () {
              var sessionId = activeState.sessionId
              if (!sessionId) return
              call('/close', { sessionId: sessionId }).then(function (result) {
                if (result.closed) setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
              }).catch(function () {})
            })
          }, PLUGIN + ': tab close handler')
          } catch (error) {
            console.error('[temp-chat] 注册失败', error)
            window.alert('[temp-chat] 注册失败：' + (error && error.message))
          }
        })

        ctx.inject(['conversation'], function (scope) {
          scope.effect(function () {
            return scope.slots.register({
              name: 'conversation.session.header.actions',
              id: PLUGIN + '-button',
              order: -10,
              inject: function (sessionId) { return { sessionId: sessionId, ctx: ctx } },
            }, TempButton)
          }, PLUGIN + ': header button')
        })
      }

      return { inject: ['slots', 'sidebarRight'], apply: register }
    },
  })
})()
