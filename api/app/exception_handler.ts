import { ExceptionHandler } from '@adonisjs/core/http'

/** Turns errors into JSON responses. Stack traces go to the log, never to the client. */
export default class HttpExceptionHandler extends ExceptionHandler {
  protected debug = false
}
