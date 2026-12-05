#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { SchedulesStack } from '../lib/schedules-stack';

const app = new App();
new SchedulesStack(app, 'PathPilotSchedules', {
  apiUrl: app.node.tryGetContext('apiUrl') ?? process.env.API_URL ?? 'https://api.example.com/api/v1',
  cronSecretParam: app.node.tryGetContext('cronSecretParam') ?? '/pathpilot/cron-secret',
});
