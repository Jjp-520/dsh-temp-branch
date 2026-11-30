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
  var ADDRESS = 'dsh-resource://tempchat/session/'
  var CONVERSATION_SLOT = 'tempchat.conversation'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      var active = { sessionId: null, parentSessionId: null, turns: 0 }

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
        var info = null
        var infoError = null
        var resource = null
        var resError = null
        try {
          info = props.useTabInfo ? props.useTabInfo() : null
        } catch (error) {
          infoError = error && error.message
        }
        var contentId = info && info.tab ? info.tab.contentId : null
        try {
          if (props.useResource && contentId) resource = props.useResource(contentId)
        } catch (error) {
          resError = error && error.message
        }
        var ready = !!(resource && resource.value !== undefined)
        if (ready) {
          return h('div', { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' } },
            h(props.SessionProvider, { session: resource.value.reference },
              props.renderSlot(CONVERSATION_SLOT, {})))
        }
        return h('div', {
          style: { padding: 12, fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap', opacity: 0.85 },
        }, [
          '临时对话 · 调试信息',
          'props: ' + Object.keys(props).join(', '),
          'contentId: ' + String(contentId),
          'useTabInfo: ' + typeof props.useTabInfo,
          'useResource: ' + typeof props.useResource,
          'SessionProvider: ' + typeof props.SessionProvider,
          'renderSlot: ' + typeof props.renderSlot,
          'infoError: ' + String(infoError),
          'resError: ' + String(resError),
          'resourceKeys: ' + (resource ? Object.keys(resource).join(',') : 'null'),
        ].join('\n'))
      }

      // ── 会话头部按钮 ───────────────────────────────────────────────
      function TempButton(props) {
        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]

        function rollback(sessionId) {
          active.sessionId = null
          active.parentSessionId = null
          active.turns = 0
          call('/close', { sessionId: sessionId }).catch(function () {})
        }

        function start(mode) {
          setBusy(true)
          call('/open', { mode: mode, parentSessionId: props.sessionId })
            .then(function (value) {
              active.sessionId = value.sessionId
              active.parentSessionId = props.sessionId
              active.turns = value.turns
              var address = tempAddress(value.sessionId, props.sessionId)
              try {
                props.ctx.sidebarRight.openResource(address, { destination: 'float' })
                console.info('[temp-chat] openResource ok', address)
              } catch (error) {
                // 开出来了但没显示：立刻回滚，别留一个看不见的会话在跑
                rollback(value.sessionId)
                throw error
              }
            })
            .catch(function (error) { window.alert('无法开启临时对话：' + error.message) })
            .then(function () { setBusy(false) })
        }

        function onClick() {
          console.info('[temp-chat] click', active.sessionId)
          if (active.sessionId) {
            if (!window.confirm('关闭当前临时对话？关闭后不留记录。')) return
            call('/close', { sessionId: active.sessionId })
              .then(function (result) {
                if (result.closed) active.sessionId = null
                else window.alert('关闭未完全成功：' + (result.reason || '未知原因'))
              })
              .catch(function (error) { window.alert(String(error.message)) })
            return
          }
          var withContext = window.confirm(
            '开启临时对话？\n\n确定 = 带上下文（最近 6 轮）\n取消 = 不带上下文',
          )
          start(withContext ? 'with-context' : 'fresh')
        }

        return h('button', {
          type: 'button',
          className: 'dsh-temp-chat-btn',
          disabled: busy,
          title: '开一个不进侧栏、关闭即销毁的临时对话',
          onClick: onClick,
        }, active.sessionId ? '关闭临时' : '临时')
      }

      // ── 注册 ──────────────────────────────────────────────────────
      function register(ctx) {
        console.info('[temp-chat] client loaded')

        // 资源 + 右栏 tab：等服务就绪再注册（缺 inject 会静默不执行，这是第一版的坑）
        ctx.inject(['resources', 'sidebarRightTabs', 'sessions', 'slots'], function (scope) {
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
