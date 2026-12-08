import { Controller, Get, Module } from '@nestjs/common';
import { DbService } from './db.service.js';
import { GameGateway, GamesController } from './game/game.gateway.js';
import { GameService } from './game/game.service.js';
import { AuthController, QuizzesController } from './quizzes/quizzes.controller.js';
import { QuizzesService } from './quizzes/quizzes.service.js';

@Controller()
class HealthController {
  @Get('healthz')
  health() {
    return { ok: true };
  }
}

@Module({
  controllers: [HealthController, AuthController, QuizzesController, GamesController],
  providers: [DbService, QuizzesService, GameService, GameGateway],
})
export class AppModule {}
