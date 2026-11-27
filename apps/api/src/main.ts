import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { uploadDir } from "./items/uploads";

/**
 * 启动 HTTP 服务，挂上全局前缀、跨域和参数校验。
 */
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.useBodyParser("json", { limit: "16mb" });
  app.useBodyParser("urlencoded", { extended: true, limit: "16mb" });
  app.useStaticAssets(uploadDir, { prefix: "/api/uploads" });
  app.setGlobalPrefix("api");
  const adminPort = process.env.ADMIN_PORT ?? "5173";
  const webPort = process.env.WEB_PORT ?? "5174";
  const origins = [adminPort, webPort].flatMap((port) => [
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
  ]);
  app.enableCors({
    origin: origins,
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
