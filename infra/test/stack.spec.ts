import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { SchedulesStack } from '../lib/schedules-stack';

const t = Template.fromStack(new SchedulesStack(new App(), 'T', { apiUrl: 'https://api.test/api/v1', cronSecretParam: '/x/secret', env: { account: '111111111111', region: 'eu-west-1' } }));

describe('SchedulesStack', () => {
  it('creates the two lambdas pointing at the right internal endpoints', () => {
    t.resourceCountIs('AWS::Lambda::Function', 2);
    t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ TARGET_PATH: '/internal/nudges/run', API_URL: 'https://api.test/api/v1' }) } });
    t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ TARGET_PATH: '/internal/links/check' }) } });
  });
  it('schedules nudges weekly on Monday and link checks nightly', () => {
    t.hasResourceProperties('AWS::Scheduler::Schedule', { ScheduleExpression: 'cron(0 9 ? * MON *)' });
    t.hasResourceProperties('AWS::Scheduler::Schedule', { ScheduleExpression: 'cron(0 3 * * ? *)' });
    t.resourceCountIs('AWS::Scheduler::Schedule', 2);
  });
  it('never puts the secret in the environment, and grants read access instead', () => {
    expect(JSON.stringify(t.toJSON())).not.toContain('ssm-secure');
    t.hasResourceProperties('AWS::IAM::Policy', { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: Match.arrayWith(['ssm:GetParameter']) })]) } });
  });
  it('lets only the scheduler invoke the functions', () => {
    t.hasResourceProperties('AWS::IAM::Role', { AssumeRolePolicyDocument: { Statement: [Match.objectLike({ Principal: { Service: 'scheduler.amazonaws.com' } })] } });
  });
});
