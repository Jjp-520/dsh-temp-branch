// dsh-temp-chat 前端（经典脚本，React 由宿主提供）
//
// 入口：会话头部「临时」按钮 → 直接弹出右栏浮动面板 → 面板内聊天。
// 单实例：一个父会话同一时间只有一个临时对话，因此用一个模块级变量记录当前 id。
;(function () {
  var PLUGIN = 'dsh-temp-chat'
  var API_PREFIX = '/api/temp-chat'
  var TAB_KIND = 'temp-chat'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      // 当前活着的临时会话（单实例）
      var active = { sessionId: null, turns: 0, mode: null }

      function call(path, body) {
        return window
          .fetch(API_PREFIX + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
          })
          .then(function (response) { return response.json() })
          .then(function (payload) {
            if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || '请求失败')
            return payload.value
          })
      }

      function openTemp(ctx, mode) {
        return call('/open', { mode: mode }).then(function (value) {
          active.sessionId = value.sessionId
          active.turns = value.turns
          active.mode = mode
          try {
            ctx.sidebarRight.openTab(TAB_KIND, { destination: 'float' })
          } catch (error) {
            ctx.sidebarRight.openTab(TAB_KIND)
          }
          return value
        })
      }

      function closeTemp(ctx) {
        var id = active.sessionId
        if (!id) return Promise.resolve({ closed: true })
        return call('/close', { sessionId: id }).then(function (result) {
          if (result.closed) {
            active.sessionId = null
            active.turns = 0
            active.mode = null
          } else {
            window.alert('关闭未完全成功：' + (result.reason || '未知原因'))
          }
          return result
        })
      }

      // ── 会话头部按钮 ────────────────────────────────────────────────
      function TempButton(props) {
        var state = React.useState(false)
        var menu = state[0]
        var setMenu = state[1]
        var busy = React.useState(false)
        var pending = busy[0]
        var setPending = busy[1]

        function start(mode) {
          setMenu(false)
          setPending(true)
          openTemp(props.ctx, mode)
            .catch(function (error) { window.alert('无法开启临时对话：' + error.message) })
            .then(function () { setPending(false) })
        }

        return h(
          'div',
          { style: { position: 'relative', display: 'inline-flex' } },
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-temp-chat-btn',
              disabled: pending,
              title: '开一个不进侧栏、关闭即销毁的临时对话',
              onClick: function () { setMenu(!menu) },
            },
            '临时',
          ),
          menu
            ? h(
                'div',
                {
                  style: {
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    marginTop: 6,
                    zIndex: 40,
                    minWidth: 180,
                    padding: 6,
                    borderRadius: 8,
                    border: '1px solid var(--dsh-border, #ddd)',
                    background: 'var(--dsh-surface, #fff)',
                    boxShadow: '0 6px 20px rgba(0,0,0,.12)',
                  },
                },
                h(
                  'button',
                  { type: 'button', onClick: function () { start('with-context') } },
                  '带上下文（最近 6 轮）',
                ),
                h(
                  'button',
                  { type: 'button', onClick: function () { start('fresh') } },
                  '不带上下文',
                ),
              )
            : null,
        )
      }

      // ── 浮窗内容 ────────────────────────────────────────────────────
      function TempPanel() {
        var info = React.useState({ sessionId: active.sessionId, turns: active.turns })
        var current = info[0]
        var refresh = info[1]

        React.useEffect(function () {
          var timer = window.setInterval(function () {
            refresh({ sessionId: active.sessionId, turns: active.turns })
          }, 500)
          return function () { window.clearInterval(timer) }
        }, [])

        if (!current.sessionId) {
          return h(
            'div',
            { style: { padding: 16, fontSize: 13, opacity: 0.7 } },
            '没有进行中的临时对话。关闭本面板后从会话头部的「临时」按钮重新开启。',
          )
        }

        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 12px',
                borderBottom: '1px solid var(--dsh-border, #eee)',
                fontSize: 13,
              },
            },
            h('span', null, '临时对话'),
            h(
              'span',
              { style: { opacity: 0.6 } },
              current.turns > 0 ? '已带入 ' + current.turns + ' 轮' : '从零开始',
            ),
            h(
              'button',
              {
                type: 'button',
                style: { marginLeft: 'auto' },
                title: '关闭并丢弃这段对话',
                onClick: function () {
                  if (!window.confirm('关闭后这段对话不会留下任何记录，确定吗？')) return
                  closeTemp(active.ctx).catch(function (error) { window.alert(String(error.message)) })
                },
              },
              '关闭',
            ),
          ),
          h(
            'div',
            { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: 12, fontSize: 13 } },
            h('div', { style: { opacity: 0.7 } }, '这里是临时对话：不进侧栏、关闭即销毁。'),
          ),
        )
      }

      return {
        apply: function (ctx) {
          active.ctx = ctx

          ctx.inject(['conversation'], function (scope) {
            scope.effect(function () {
              var dispose = scope.slots.register(
                {
                  name: 'conversation.session.header.actions',
                  id: PLUGIN + '-button',
                  order: -10,
                  inject: function (sessionId) { return { sessionId: sessionId, ctx: ctx } },
                },
                TempButton,
              )
              return function () { dispose() }
            }, PLUGIN + ': header button')
          })

          ctx.effect(function () {
            var dropTab = ctx.sidebarRightTabs.register({
              id: PLUGIN,
              kind: TAB_KIND,
              title: function () { return '临时对话' },
            })
            var dropBody = ctx.slots.register(
              { name: 'sidebar.right.pane.tab', key: PLUGIN },
              TempPanel,
            )
            return function () {
              dropBody()
              dropTab()
            }
          }, PLUGIN + ': tab type')
        },
      }
    },
  })
})()
