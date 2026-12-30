import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse() as string | { message?: string | string[]; error?: string };
      if (typeof body === 'string') message = body;
      else { message = body.message ?? exception.message; error = body.error ?? exception.name; }
    } else if (typeof exception === 'object' && exception !== null && 'code' in exception) {
      // Prisma errors: map known codes to generic messages, never echo internals.
      const code = String((exception as { code: unknown }).code);
      if (code === 'P2002') { status = HttpStatus.CONFLICT; message = 'Unique constraint violation'; error = 'Conflict'; }
      else if (code === 'P2025') { status = HttpStatus.NOT_FOUND; message = 'Record not found'; error = 'Not Found'; }
      else if (code === 'P2003') { status = HttpStatus.BAD_REQUEST; message = 'Related record not found'; error = 'Bad Request'; }
    }
    if (status >= 500) {
      // Stack/Prisma detail goes to server logs only.
      this.logger.error(`${req.method} ${String(req.url).split('?')[0]}`, exception instanceof Error ? exception.stack : String(exception));
      if (process.env.NODE_ENV === 'production') {
        message = 'Internal server error';
        error = 'Internal Server Error';
      }
    }
    // Path without query string: never reflect query params back to the client.
    const path = String(req.url ?? '').split('?')[0];
    res.status(status).json({ statusCode: status, message, error, timestamp: new Date().toISOString(), path });
  }
}
