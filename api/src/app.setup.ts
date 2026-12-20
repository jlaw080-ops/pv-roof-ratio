import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  type INestApplication,
} from '@nestjs/common';

export const GENERIC_ERROR_MESSAGE = '서버 오류가 발생했습니다.';
export const TOO_LARGE_BODY_MESSAGE = '요청이 너무 큽니다. 건물 선택을 줄여 다시 시도해 주세요.';
export const JSON_BODY_LIMIT = '2mb';
export const BAD_JSON_MESSAGE = '요청 본문을 읽지 못했습니다. 형식을 확인해 주세요.';

/** 모든 오류 응답 본문을 정확히 { message } 하나로 만든다. */
@Catch()
export class MessageOnlyExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      // 잘못된 JSON 본문: 어댑터가 body-parser의 SyntaxError를 400으로 바꿔 넘긴다.
      if (exception.getStatus() === 413) {
        res.status(413).json({ message: TOO_LARGE_BODY_MESSAGE });
        return;
      }
      if (exception.cause instanceof SyntaxError) {
        res.status(exception.getStatus()).json({ message: BAD_JSON_MESSAGE });
        return;
      }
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
  // 단지의 건물 윤곽 목록이 기본 한도(100kb)를 넘을 수 있다.
  (app as NestExpressApplication).useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: webOrigin.trim().replace(/\/+$/, '') });
  app.useGlobalFilters(new MessageOnlyExceptionFilter());
}
