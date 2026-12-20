import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  type INestApplication,
} from '@nestjs/common';

export const GENERIC_ERROR_MESSAGE = '서버 오류가 발생했습니다.';

/** 모든 오류 응답 본문을 정확히 { message } 하나로 만든다. */
@Catch()
export class MessageOnlyExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : typeof (body as { message?: unknown }).message === 'string'
            ? (body as { message: string }).message
            : Array.isArray((body as { message?: unknown }).message)
              ? ((body as { message: string[] }).message).join(' ')
              : exception.message;
      res.status(exception.getStatus()).json({ message });
      return;
    }
    console.error(exception);
    res.status(500).json({ message: GENERIC_ERROR_MESSAGE });
  }
}

export function configureApp(app: INestApplication, webOrigin: string): void {
  app.setGlobalPrefix('api');
  app.enableCors({ origin: webOrigin });
  app.useGlobalFilters(new MessageOnlyExceptionFilter());
}
