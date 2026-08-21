import http from 'http';
import { Server } from 'socket.io';
import app from './app';
import { env } from './config/env';

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: env.corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  socket.on('error', (error) => {
    console.error(`Socket ${socket.id} error:`, error);
  });

  socket.on('disconnect', (reason) => {
    console.log('User disconnected:', socket.id, reason);
  });
});

io.engine.on('connection_error', (error) => {
  console.error('Socket.IO connection error:', error);
});

server.on('error', (error) => {
  console.error('HTTP server error:', error);
  process.exit(1);
});

server.listen(env.port, () => {
  console.log(`Server is running on port ${env.port}`);
});

const shutdown = (signal: string) => {
  console.log(`Received ${signal}, shutting down`);
  server.close((error) => {
    if (error) {
      console.error('Error while closing server:', error);
      process.exit(1);
    }
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
  process.exit(1);
});

export { io };
