import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';
import * as path from 'node:path';

export interface SchedulesProps extends StackProps {
  /** Base URL of the deployed API, including /api/v1. */
  apiUrl: string;
  /** SSM SecureString parameter holding the API's CRON_SECRET (create it once, out of band). */
  cronSecretParam: string;
}

/** Two scheduled jobs: Monday weekly nudge emails, and a nightly check of every resource link. */
export class SchedulesStack extends Stack {
  constructor(scope: Construct, id: string, props: SchedulesProps) {
    super(scope, id, props);
    const secret = ssm.StringParameter.fromSecureStringParameterAttributes(this, 'CronSecret', { parameterName: props.cronSecretParam });

    const job = (name: string, targetPath: string, cron: scheduler.CfnSchedule.FlexibleTimeWindowProperty | undefined, expression: string, timeout: Duration) => {
      const fn = new lambda.Function(this, `${name}Fn`, {
        runtime: lambda.Runtime.NODEJS_24_X,
        handler: 'index.handler',
        code: lambda.Code.fromAsset(path.join(__dirname, '../lambdas/trigger')),
        timeout,
        memorySize: 128,
        logGroup: new logs.LogGroup(this, `${name}Logs`, { retention: logs.RetentionDays.ONE_MONTH }),
        environment: { API_URL: props.apiUrl, TARGET_PATH: targetPath, CRON_SECRET_PARAM: props.cronSecretParam },
      });
      const role = new iam.Role(this, `${name}SchedulerRole`, { assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com') });
      secret.grantRead(fn);
      fn.grantInvoke(role);
      new scheduler.CfnSchedule(this, `${name}Schedule`, {
        scheduleExpression: expression,
        scheduleExpressionTimezone: 'UTC',
        flexibleTimeWindow: cron ?? { mode: 'OFF' },
        target: { arn: fn.functionArn, roleArn: role.roleArn, retryPolicy: { maximumRetryAttempts: 2 } },
      });
      return fn;
    };

    job('WeeklyNudge', '/internal/nudges/run', undefined, 'cron(0 9 ? * MON *)', Duration.minutes(5));
    job('LinkChecker', '/internal/links/check', undefined, 'cron(0 3 * * ? *)', Duration.minutes(15));
  }
}
