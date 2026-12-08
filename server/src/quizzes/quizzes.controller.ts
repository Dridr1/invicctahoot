import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { pinMatches } from '../config.js';
import { QuizzesService } from './quizzes.service.js';
import { parseQuiz } from './validate.js';

@Injectable()
export class PinGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!pinMatches(req.header('x-hoot-pin'))) throw new UnauthorizedException('PIN incorreto.');
    return true;
  }
}

@Controller('api')
export class AuthController {
  /** O painel confere o PIN antes de guardá-lo no navegador. */
  @Post('auth')
  @HttpCode(204)
  @UseGuards(PinGuard)
  check() {}
}

@Controller('api/quizzes')
@UseGuards(PinGuard)
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  @Get()
  list() {
    return this.quizzes.list().map((q) => ({
      id: q.id,
      title: q.title,
      questionCount: q.questions.length,
      updatedAt: q.updatedAt,
    }));
  }

  @Get(':id')
  get(@Param('id') id: string) {
    const quiz = this.quizzes.get(id);
    if (!quiz) throw new NotFoundException('Quiz não encontrado.');
    return quiz;
  }

  @Post()
  create(@Body() body: unknown) {
    const parsed = parseQuiz(body);
    if (!parsed.ok) throw new BadRequestException(parsed.errors);
    return this.quizzes.create(parsed.value);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: unknown) {
    const parsed = parseQuiz(body);
    if (!parsed.ok) throw new BadRequestException(parsed.errors);
    const quiz = this.quizzes.update(id, parsed.value);
    if (!quiz) throw new NotFoundException('Quiz não encontrado.');
    return quiz;
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    if (!this.quizzes.remove(id)) throw new NotFoundException('Quiz não encontrado.');
  }
}
