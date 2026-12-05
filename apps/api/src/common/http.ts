import { HttpException, HttpStatus } from '@nestjs/common';

export const tooMany = (message: string) => new HttpException({ statusCode: 429, error: 'Too Many Requests', message }, HttpStatus.TOO_MANY_REQUESTS);
