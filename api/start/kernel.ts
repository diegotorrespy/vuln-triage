import router from '@adonisjs/core/services/router'
import server from '@adonisjs/core/services/server'

server.errorHandler(() => import('../app/exception_handler.js'))

/** Runs on every request. */
server.use([() => import('#middleware/force_json_middleware')])

/** Runs on every request that matches a route. */
router.use([
  () => import('@adonisjs/core/bodyparser_middleware'),
  () => import('@adonisjs/auth/initialize_auth_middleware'),
])

/** Runs only on routes that ask for it. */
export const middleware = router.named({
  auth: () => import('#middleware/auth_middleware'),
})
