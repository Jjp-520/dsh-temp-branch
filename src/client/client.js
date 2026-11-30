// dsh-temp-chat 鍓嶇锛堢粡鍏歌剼鏈紝React 鐢卞涓绘彁渚涳級
//
// 褰㈡€佸弬鐓у畼鏂?dsh-client-ui-subagent 鐨?sidebar-chat锛?//   璧勬簮 dsh-resource://tempchat/session/<id>?parent=<pid>
//   鈫?鍙虫爮 tab 绫诲瀷锛坧atterns 鍖归厤璇ヨ祫婧愶級
//   鈫?tab 姝ｆ枃鐢?SessionProvider 鍖呬綇浼氳瘽锛屾覆鏌?conversation.content锛坋mbedded锛?// 杩欐牱娴獥閲屽氨鏄?*鐪熸鐨勫璇濈晫闈?*锛堟秷鎭祦銆佽緭鍏ユ銆佸伐鍏峰崱鐗囥€佸鎵癸級锛屼笉鐢ㄨ嚜宸遍噸鍐欍€?;(function () {
  var PLUGIN = 'dsh-temp-chat'
  var API_PREFIX = '/api/temp-chat'
  var ADDRESS = 'dsh-resource://tempchat/session/'
  var CONVERSATION_SLOT = 'tempchat.conversation'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      // 鈹€鈹€ 娴獥鐭╁舰锛堜笌 src/client/rect.js 鍚屼竴濂楅€昏緫锛岄偅杈规湁鍗曟祴锛夆攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€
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

      // 褰撳墠涓存椂浼氳瘽锛堟瘡涓埗浼氳瘽鍙厑璁镐竴涓級锛岀敤璁㈤槄璁╂寜閽笌闈㈡澘鍚屾鍒锋柊
      var activeState = { sessionId: null, parentSessionId: null, tabId: null, turns: 0 }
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

      // 鈹€鈹€ 璧勬簮鍦板潃 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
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

      // 鈹€鈹€ RPC 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
      function call(path, body) {
        return window.fetch(API_PREFIX + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        })
          .then(function (r) { return r.json() })
          .then(function (payload) {
            if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || '璇锋眰澶辫触')
            return payload.value
          })
      }

      // 鈹€鈹€ 浼氳瘽娓叉煋锛堢収鎼畼鏂?sidebar-chat 鐨勪笁灞傦級鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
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
          }, '涓存椂瀵硅瘽娓叉煋澶辫触锛? + (error && error.message))
        }
      }

      function SidebarTab(props) {
        var info = props.useTabInfo()
        var contentId = info && info.tab ? info.tab.contentId : null
        var resource = null
        try {
          if (props.useResource && contentId) resource = props.useResource(contentId)
        } catch (error) {
          console.warn('[temp-chat] resource unavailable', error)
        }
        var ready = !!(resource && resource.value !== undefined)

        // 浼氳瘽宸茬粡涓嶅湪浜嗭紙涓婃宕╂簝/寮洪€€鐣欎笅鐨?tab锛夛細3 绉掑悗鑷姩鍏虫帀杩欎釜绌烘爣绛?        React.useEffect(function () {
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
          return h('div', { style: { padding: 12, fontSize: 13, opacity: 0.7 } }, '涓存椂瀵硅瘽宸茬粨鏉?)
        }
        return h('div', { style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' } },
          h(props.SessionProvider, { session: resource.value.reference },
            props.renderSlot(CONVERSATION_SLOT, {})))
      }

      // 鈹€鈹€ 浼氳瘽澶撮儴鎸夐挳 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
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
              var address = tempAddress(value.sessionId, props.sessionId)
              var rect = clampRect(loadRect(props.sessionId), viewportSize())
              try {
                // 鐩存帴浠ユ诞鍔ㄦ柟寮忔墦寮€锛氬厛鍋滈潬鍐?float 浼氬崱鍦ㄥ彸鏍忛噷锛屼笖浼氬厛闂竴涓嬩晶鏍?                props.ctx.sidebarRight.openResource(address, { destination: 'float' })
              } catch (error) {
                rollback(value.sessionId)
                throw error
              }
              // 鏍囩灏变綅鍚庡啀璇曚竴娆?float锛堝凡娴姩鏃舵槸鏃犳搷浣滐級锛屽苟璁颁綇鐭╁舰
              var place = function () {
                try {
                  var tab = props.ctx.sidebarRight.active ? props.ctx.sidebarRight.active() : null
                  if (!tab || tab.kind !== 'tempchat') return false
                  setActive({ tabId: tab.id })
                  if (typeof props.ctx.sidebarRight.float === 'function') {
                    props.ctx.sidebarRight.float(tab.id, {
                      x: rect.x, y: rect.y, w: rect.w, h: rect.h,
                      width: rect.w, height: rect.h,
                    })
                  }
                  saveRect(props.sessionId, rect)
                  return true
                } catch (_e) {
                  return false
                }
              }
              if (!place()) window.setTimeout(place, 250)
            })
            .catch(function (error) { window.alert('鏃犳硶寮€鍚复鏃跺璇濓細' + error.message) })
            .then(function () { setBusy(false) })
        }

        function stop() {
          var sessionId = active.sessionId
          var tabId = active.tabId
          if (!sessionId) return
          setBusy(true)
          call('/close', { sessionId: sessionId })
            .then(function (result) {
              if (!result.closed) {
                window.alert('鍏抽棴鏈畬鍏ㄦ垚鍔燂細' + (result.reason || '鏈煡鍘熷洜'))
                return
              }
              closeTab(tabId)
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
            ? (mine ? '鍏抽棴骞朵涪寮冭繖娈典复鏃跺璇? : '寮€涓€涓笉杩涗晶鏍忋€佸叧闂嵆閿€姣佺殑涓存椂瀵硅瘽')
            : ('涓存椂瀵硅瘽涓嶅彲鐢細' + (status.reason || '鏈氨缁?)),
          onClick: function () { mine ? stop() : start() },
        }, status.ready ? (mine ? '鍏抽棴涓存椂' : '涓存椂') : '涓存椂锛堜笉鍙敤锛?)
      }

      // 鈹€鈹€ 娉ㄥ唽 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
      function register(ctx) {
        // 椤甸潰鍒锋柊鍚庢棫鐨勪复鏃朵細璇濆彲鑳借繕鍦?host 閲岃窇锛氬惎鍔ㄥ嵆鍏ㄩ儴娓呮帀锛堣璁★細鍒锋柊 = 鍏抽棴锛?        call('/close-all', {}).then(function (result) {
          if (result && result.total) console.info('[temp-chat] closed orphans on load', result)
        }).catch(function () {})

        // 璧勬簮 + 鍙虫爮 tab锛氱瓑鏈嶅姟灏辩华鍐嶆敞鍐岋紙缂?inject 浼氶潤榛樹笉鎵ц锛岃繖鏄涓€鐗堢殑鍧戯級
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
                // 鎸夋櫘閫氫細璇?id retain锛氫紶瀛愪唬鐞嗗湴鍧€浼氳 UI 鎶婂畠褰撳瓙浼氳瘽鑰屽彉鍙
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
              title: function () { return '涓存椂瀵硅瘽' },
            })
            console.info('[temp-chat] tab type registered')
            return dispose
          }, PLUGIN + ': tab type')

          scope.effect(function () {
            return scope.slots.inject('sidebar.right.pane.tab', function () {
              var children = {}
              children[CONVERSATION_SLOT] = { kind: 'single', scope: 'session' }
              var disposers = []
              // 姝ｆ枃鏃㈠彲鑳芥寜绫诲瀷 id 鏌ワ紝涔熷彲鑳芥寜 kind 鏌モ€斺€斾袱涓兘娉ㄥ唽锛屽懡涓摢涓畻鍝釜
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

          // 鐩存帴鍏虫帀 tab锛堣€屼笉鏄偣鎴戜滑鐨勬寜閽級鏃讹紝涔熻鎶?host 浼氳瘽鍏虫帀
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
            console.error('[temp-chat] 娉ㄥ唽澶辫触', error)
            window.alert('[temp-chat] 娉ㄥ唽澶辫触锛? + (error && error.message))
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
