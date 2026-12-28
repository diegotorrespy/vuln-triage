import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const LoginController = () => import('#controllers/login_controller')
const ChatController = () => import('#controllers/chat_controller')
const FindingsController = () => import('#controllers/findings_controller')
const McpController = () => import('#controllers/mcp_controller')
const ProposalsController = () => import('#controllers/proposals_controller')

router.where('id', router.matchers.number())

router.post('/api/login', [LoginController, 'store'])

// Everything else needs a logged-in user. There is no route to create a
// proposal: only an AI does that, through the chat or MCP.
router
  .group(() => {
    router.post('chat', [ChatController, 'store'])
    router.any('mcp', [McpController, 'handle'])
    router.get('findings', [FindingsController, 'index'])
    router.get('proposals', [ProposalsController, 'index'])
    router.post('proposals/:id/approve', [ProposalsController, 'approve'])
    router.post('proposals/:id/reject', [ProposalsController, 'reject'])
  })
  .prefix('/api')
  .use(middleware.auth())
