// dsh-temp-branch 前端（经典脚本，React 由宿主提供）
//
// 形态参照官方 dsh-client-ui-subagent 的 sidebar-chat：
//   资源 dsh-resource://tempchat/session/<id>?parent=<pid>
//   → 右栏 tab 类型（patterns 匹配该资源）
//   → tab 正文用 SessionProvider 包住会话，渲染 conversation.content（embedded）
// 这样浮窗里就是**真正的对话界面**（消息流、输入框、工具卡片、审批），不用自己重写。
;(function () {
  var PLUGIN = 'dsh-temp-branch'
  var API_PREFIX = '/api/temp-chat'
  var ADDRESS = 'dsh-resource://tempchat/session/'
  var CONVERSATION_SLOT = 'tempchat.conversation'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      // 当前临时会话（每个父会话只允许一个），用订阅让按钮与面板同步刷新
      var activeState = { sessionId: null, parentSessionId: null, tabId: null, turns: 0 }
      var activeRoot = null // 浮动面板里我们的容器，关闭前用它读真实矩形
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
      function tempAddress(sessionId, parentSessionId) {
        var query = new URLSearchParams({ parent: parentSessionId || '' })
        return ADDRESS + encodeURIComponent(sessionId) + '?' + query.toString()
      }

      function parseAddress(value) {
        var url
        try { url = new URL(value) } catch (_e) { return undefined }
        if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'tempchat') return undefined
        var parts = url.pathname.split('/').filter(Boolean)
        if (parts.length !== 2 || parts[0] !== 'session') return undefined
        try {
          return { sessionId: decodeURIComponent(parts[1]), parentSessionId: url.searchParams.get('parent') || '' }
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
          .then(function (r) {
            return r.text().then(function (text) {
              if (!r.ok) {
                // 路由不存在时网关返回的是纯文本（例如 not found），不能按 JSON 解析
                throw new Error('HTTP ' + r.status + '：' + String(text || '').slice(0, 160))
              }
              try {
                return JSON.parse(text)
              } catch (_e) {
                throw new Error('响应不是 JSON：' + String(text || '').slice(0, 160))
              }
            })
          })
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
        var rootRef = React.useRef(null)
        var resource = null
        try {
          if (props.useResource && contentId) resource = props.useResource(contentId)
        } catch (error) {
          console.warn('[temp-chat] resource unavailable', error)
        }
        var ready = !!(resource && resource.value !== undefined)
        // 所有 hook 必须在任何条件 return 之前：上次把 useState 放在提前 return 之后，
        // ready 翻转时钩子数量变化，组件直接崩掉、面板空白。
        // 存的是“正在执行哪种带回”：null | 'raw' | 'summary'，两个按钮共用一个状态。
        var bringPair = React.useState(null)
        var bringing = bringPair[0]
        var setBringing = bringPair[1]
        // 带回成功后就地闪一下按钮文字（1.2 秒），不弹任何窗口
        var donePair = React.useState(null)
        var done = donePair[0]
        var setDone = donePair[1]

        // 会话已经不在了（上次崩溃/强退留下的 tab）：3 秒后自动关掉这个空标签
        React.useEffect(function () {
          if (ready) return undefined
          var timer = window.setTimeout(function () {
            try {
              var actions = info && info.tab && info.tab.actions
              if (actions && typeof actions.close === 'function') actions.close()
            } catch (_e) {}
          }, 3000)
          return function () { window.clearTimeout(timer) }
        }, [ready])

        if (!ready) {
          return h('div', { style: { padding: 12, fontSize: 13, opacity: 0.7 } }, '临时对话已结束')
        }
        var parsedAddress = parseAddress(String(contentId || ''))

        function bringBack(mode) {
          if (bringing) return
          setBringing(mode)
          var sessionId = resource.value.sessionId
          call('/bring-back', {
            parentSessionId: parsedAddress && parsedAddress.parentSessionId,
            sessionId: sessionId,
            mode: mode,
          })
            .then(function (value) {
              // 成功后不弹窗：主对话里已经出现那条消息，本身就是反馈
              if (value && value.length) {
                console.info('[temp-chat] brought back ' + value.length + ' chars (' + value.mode + ')')
                setDone(mode)
                window.setTimeout(function () { setDone(null) }, 1200)
              }
            })
            .catch(function (error) { window.alert('带回失败：' + error.message) })
            .then(function () { setBringing(null) })
        }

        // 普通函数，不是组件——不引入 hook，可以安全地在条件 return 之后定义
        function bringButton(mode, label, busyLabel, title) {
          var mine = bringing === mode
          return h('button', {
            type: 'button',
            title: title,
            disabled: !!bringing,
            onClick: function () { bringBack(mode) },
            style: {
              padding: '5px 12px', fontSize: 12, lineHeight: '20px',
              borderRadius: 999,
              border: '1px solid transparent',
              background: 'var(--dsh-accent, var(--dsh-color-accent, #2f6fed))',
              color: '#fff',
              boxShadow: '0 2px 8px rgba(47,111,237,.25)',
              cursor: bringing ? 'default' : 'pointer',
              opacity: mine ? 0.6 : bringing ? 0.75 : 1,
            },
          }, mine ? busyLabel : (done === mode ? '已带回 ✓' : label))
        }

        return h('div', {
          ref: rootRef,
          style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' },
        },
        h('div', {
          style: {
            position: 'absolute', left: 12, top: 52, zIndex: 6,
            display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8,
          },
        },
        bringButton('raw', '带回原文', '带回中…', '把最后一条回答原样写回主对话（不调模型，最快）'),
        bringButton('summary', '总结并带回', '总结中…', '让模型把这段讨论总结成结论，再写回主对话')),
        h(props.SessionProvider, { session: resource.value.reference },
          props.renderSlot(CONVERSATION_SLOT, {})))
      }

      // ── 会话头部按钮 ───────────────────────────────────────────────
      function TempActions(props) {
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

        function closeTab(tabId) {
          try {
            var target = tabId
            if (!target && props.ctx.sidebarRight.active) {
              var tab = props.ctx.sidebarRight.active()
              if (tab && tab.kind === 'tempchat') target = tab.id
            }
            if (target) props.ctx.sidebarRight.close(target)
          } catch (error) {
            console.warn('[temp-chat] close tab failed', error)
          }
        }

        function rollback(sessionId) {
          setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
          call('/close', { sessionId: sessionId }).catch(function () {})
        }

        function start(mode) {
          setBusy(true)
          call('/open', { mode: mode, parentSessionId: props.sessionId })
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

        // 就开在右侧栏里：不浮动、不指定矩形，位置与宽度交给侧栏自己
        function openWith(sessionId) {
          var address = tempAddress(sessionId, props.sessionId)
          try {
            props.ctx.sidebarRight.openResource(address)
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
          var tabId = active.tabId
          if (!sessionId) return
          setBusy(true)
          call('/close', { sessionId: sessionId })
            .then(function (result) {
              if (!result.closed) {
                var stopped = result.steps && result.steps.stopped
                window.alert(stopped
                  ? '会话已停止，但没有完全释放：' + (result.reason || '未知原因') + '\n重启 DSH 后会清理干净。'
                  : '关闭未完成：' + (result.reason || '未知原因'))
                return
              }
              closeTab(tabId)
              // 关掉标签后把这一列收回去，否则会留下一个空侧栏
              try {
                var bar = props.ctx.sidebarRight
                if (bar && typeof bar.isExpanded === 'function' && typeof bar.toggleExpanded === 'function' && bar.isExpanded()) {
                  bar.toggleExpanded()
                }
              } catch (error) {
                console.warn('[temp-chat] collapse sidebar failed', error)
              }
              setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
            })
            .catch(function (error) { window.alert(String(error.message)) })
            .then(function () { setBusy(false) })
        }

        // 图形全部用内联 SVG 画：文字符号（×、带、空）靠行高居中，永远差半个像素，
        // 而且不同字体下大小不一。SVG 是几何居中，缩放任意尺寸都不糊。
        var GLYPH = 18 // 26px 圆里的图形边长（留 4px 边）
        function Icon(props) {
          var k = GLYPH
          var wrap = {
            width: k, height: k, viewBox: '0 0 100 100',
            xmlns: 'http://www.w3.org/2000/svg',
            'aria-hidden': 'true', focusable: 'false',
            style: { display: 'block', pointerEvents: 'none' },
          }
          var bg = props.bg
          if (props.kind === 'exit') {
            // 两条对角线，round 端点，交点正好在圆心（50,50）
            return h('svg', wrap,
              h('path', { key: 'a', d: 'M31 31 L69 69', stroke: '#fff', strokeWidth: 13, strokeLinecap: 'round', fill: 'none' }),
              h('path', { key: 'b', d: 'M69 31 L31 69', stroke: '#fff', strokeWidth: 13, strokeLinecap: 'round', fill: 'none' }))
          }
          var shapes = []
          if (props.kind === 'ctx') {
            // 后层气泡＝被带进来的前文：细描边 + 淡填充，有形状但不抢主体
            shapes.push(h('rect', {
              key: 'back', x: 46, y: 4, width: 48, height: 32, rx: 11,
              fill: '#fff', fillOpacity: 0.28,
              stroke: '#fff', strokeOpacity: 0.95, strokeWidth: 6,
            }))
          }
          // 用圆底色描一圈再叠白面，制造两气泡之间的缝隙（否则会粘成一坨）
          shapes.push(h('rect', {
            key: 'gap', x: 8, y: 26, width: 68, height: 40, rx: 15,
            fill: 'none', stroke: bg, strokeWidth: 10,
          }))
          // 尖脚先画、气泡后画，两者白色相叠，接缝处不会有缝
          shapes.push(h('path', {
            key: 'tail', d: 'M22 62 L44 62 L26 92 Z', fill: '#fff',
          }))
          shapes.push(h('rect', {
            key: 'body', x: 8, y: 26, width: 68, height: 40, rx: 15, fill: '#fff',
          }))
          return h('svg', wrap, shapes)
        }

        function round(kind, color, title, onClick) {
          // 会话头部空间小：26px 圆、无边框、带一点投影；内容用 flex 居中
          return h('button', {
            type: 'button',
            className: 'dsh-temp-branch-' + kind,
            title: title,
            'aria-label': title,
            disabled: busy || !status.ready,
            onClick: onClick,
            style: {
              width: 26, height: 26, borderRadius: '50%', border: 'none', padding: 0,
              background: color, color: '#fff',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              lineHeight: 0,
              cursor: busy || !status.ready ? 'default' : 'pointer',
              opacity: busy || !status.ready ? 0.55 : 1,
              boxShadow: '0 1px 3px rgba(0,0,0,.18)',
              flex: '0 0 auto',
            },
          }, h(Icon, { kind: kind, bg: color }))
        }

        // 已经在临时对话里：只留一个红色 ×（退出）
        if (mine) {
          return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
            round('exit', '#dc2626', status.ready
              ? '退出临时对话（丢弃这段旁支）'
              : ('临时对话不可用：' + (status.reason || '未就绪')), stop))
        }

        // 平时：蓝＝带上下文，黄＝空对话
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          round('ctx', '#2f6fed', status.ready
            ? '带上下文开临时对话（最近 6 轮）'
            : ('临时对话不可用：' + (status.reason || '未就绪')), function () { start('with-context') }),
          round('fresh', '#f59e0b', status.ready
            ? '不带上下文，从空对话开始'
            : ('临时对话不可用：' + (status.reason || '未就绪')), function () { start('fresh') }))
      }

      // ── 注册 ──────────────────────────────────────────────────────
      function register(ctx) {
        // 页面刷新后旧的临时会话可能还在 host 里跑：启动即全部清掉（设计：刷新 = 关闭）
        call('/close-all', {}).then(function (result) {
          if (result && result.total) console.info('[temp-chat] closed orphans on load', result)
        }).catch(function () {})

        // 资源 + 右栏 tab：等服务就绪再注册（缺 inject 会静默不执行，这是第一版的坑）
        ctx.inject(['resources', 'sidebarRightTabs', 'sessions', 'slots', 'sidebarRight'], function (scope) {
          try {
          scope.effect(function () {
            return scope.resources.register({
              protocol: 'tempchat',
              async *open(resourceAddress, options) {
                console.info('[temp-chat] resource open', resourceAddress)
                var parsed = parseAddress(resourceAddress)
                if (parsed === undefined) throw new Error('temp-chat: invalid address ' + resourceAddress)
                var signal = options.signal
                if (signal.aborted) return
                // 按普通会话 id retain：传子代理地址会让 UI 把它当子会话而变只读
                var reference
                try {
                  reference = scope.sessions.retain(parsed.sessionId, { source: 'tempChat', signal: signal })
                } catch (error) {
                  console.warn('[temp-chat] retain by id failed, falling back to address', error)
                  reference = scope.sessions.retain({
                    parentSessionId: parsed.parentSessionId,
                    childSessionId: parsed.sessionId,
                    mode: 'unknown',
                  }, { source: 'tempChat', signal: signal })
                }
                try {
                  console.info('[temp-chat] resource retained', parsed.sessionId)
                  yield { ok: true, value: { sessionId: parsed.sessionId, reference: reference } }
                  await untilAbort(signal)
                } catch (error) {
                  console.error('[temp-chat] resource failed', error)
                  throw error
                } finally {
                  reference.release()
                }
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
            }, TempActions)
          }, PLUGIN + ': header button')

        })
      }

      return { inject: ['slots', 'sidebarRight'], apply: register }
    },
  })
})()
