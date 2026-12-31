import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import { connectDatabase } from './config/db.js';
import { validateEnv } from './config/env.js';
import budgetRoutes from './routes/budget.routes.js';
import consumptionRouter from './routes/consumption.routes.js';
import tariffsRouter from './routes/tariffs.routes.js';
import alertsRouter from './routes/alerts.routes.js';
import notificationsRouter from './routes/notifications.routes.js';
import remindersRouter from './routes/reminders.routes.js';
import analyticsIntegrationRouter from './routes/analyticsIntegration.routes.js';
import carbonRouter from './routes/carbon.routes.js';
import smartMetersRouter from './routes/smartMeters.routes.js';
import expenseSummaryRouter from './routes/expenseSummary.routes.js';
import paymentRouter from './routes/payment.routes.js';
import electricityAccountsRouter from './routes/electricityAccounts.routes.js';
import waterAccountsRouter from './routes/waterAccounts.routes.js';
import gasAccountsRouter from './routes/gasAccounts.routes.js';
import internetAccountsRouter from './routes/internetAccounts.routes.js';
import utilityAccountsRouter from './routes/utilityAccounts.routes.js';
import billsRouter from './routes/bills.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requireActiveUser } from './middleware/activeUser.js';

const app = express();
app.use(express.json());

async function start(): Promise<void> {
  try {
    const env = validateEnv();
    app.use(cors({ origin: env.corsOrigin }));

    app.get('/api/health', (_req, res) => {
      const dbState = mongoose.connection.readyState;
      res.status(200).json({
        status: 'ok',
        service: 'billwise-api',
        database: dbState === 1 ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString(),
      });
    });

    app.use('/api/budgets', budgetRoutes);
    app.use('/api/expenses', expenseSummaryRouter);
    app.use('/api/payments', paymentRouter);
    app.use('/api/consumption', consumptionRouter);
    app.use('/api/tariffs', tariffsRouter);
    app.use('/api/alerts', alertsRouter);
    app.use('/api/notifications', requireActiveUser, notificationsRouter);
    app.use('/api/reminders', remindersRouter);
    app.use('/api/analytics', analyticsIntegrationRouter);
    app.use('/api/carbon', carbonRouter);
    app.use('/api/meters', smartMetersRouter);
    app.use('/api/utility-accounts/electricity', electricityAccountsRouter);
    app.use('/api/utility-accounts/water', waterAccountsRouter);
    app.use('/api/utility-accounts/gas', gasAccountsRouter);
    app.use('/api/utility-accounts/internet', internetAccountsRouter);
    app.use('/api/utility-accounts', utilityAccountsRouter);
    app.use('/api/bills', billsRouter);
    app.use(notFoundHandler);
    app.use(errorHandler);

    await connectDatabase(env.mongoUri);
    app.listen(env.port, () => {
      console.log(`BillWise API listening on http://localhost:${env.port}`);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown startup error';
    console.error(`Server startup aborted: ${message}`);
    process.exit(1);
  }
}

void start();
