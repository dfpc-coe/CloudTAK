import cf from '@openaddresses/cloudfriend';
import fs from 'fs';
import path from 'path';
import url from 'url';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

const HIGH = [cf.join(['arn:', cf.partition, ':sns:', cf.region, ':', cf.accountId, ':tak-cloudtak-', cf.ref('Environment'), '-high-urgency'])];

// Inline Lambda code is limited to 4096 characters
const code = fs.readFileSync(path.join(__dirname, './lib/pushrelay-lambda.cjs'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//') && !line.startsWith('/*'))
    .join('\n');

if (code.length > 4096) throw new Error(`lib/pushrelay-lambda.cjs is ${code.length} characters inline, the limit is 4096`);

const domain = cf.join([cf.ref('SubdomainPrefix'), '.', cf.importValue(cf.join(['tak-vpc-', cf.ref('Environment'), '-hosted-zone-name']))]);

export default cf.merge({
    Description: 'Push notification relay for CloudTAK servers that use the published mobile apps',
    Parameters: {
        Environment: {
            Description: 'VPC/ECS Stack to deploy into',
            Type: 'String',
            Default: 'prod'
        },
        SubdomainPrefix: {
            Type: 'String',
            Description: 'Prefix of domain: ie "push" of push.example.com',
            Default: 'push'
        },
        RateLimit: {
            Type: 'Number',
            Description: 'Sustained notifications per second accepted across all servers',
            Default: 50
        },
        BurstLimit: {
            Type: 'Number',
            Description: 'Burst of notifications accepted across all servers',
            Default: 200
        },
        LogRetentionDays: {
            Type: 'Number',
            Description: 'Days that relay logs are retained',
            Default: 30
        }
    },
    Resources: {
        /**
         * Firebase service account of the published mobile apps - replace the
         * placeholder with the project_id, client_email & private_key of its JSON key
         */
        PushRelayFirebaseSecret: {
            Type: 'AWS::SecretsManager::Secret',
            Properties: {
                Name: cf.join([cf.stackName, '/firebase']),
                Description: 'Firebase service account used to deliver push notifications',
                SecretString: '{"project_id":"","client_email":"","private_key":""}'
            }
        },

        /**
         * Enrolled servers: { id, hash: SHA-256 hex of the secret, name, disabled }
         */
        PushRelayServerTable: {
            Type: 'AWS::DynamoDB::Table',
            DeletionPolicy: 'Retain',
            UpdateReplacePolicy: 'Retain',
            Properties: {
                TableName: cf.join([cf.stackName, '-servers']),
                BillingMode: 'PAY_PER_REQUEST',
                AttributeDefinitions: [{
                    AttributeName: 'id',
                    AttributeType: 'S'
                }],
                KeySchema: [{
                    AttributeName: 'id',
                    KeyType: 'HASH'
                }],
                PointInTimeRecoverySpecification: {
                    PointInTimeRecoveryEnabled: true
                },
                SSESpecification: {
                    SSEEnabled: true
                }
            }
        },

        PushRelayLogs: {
            Type: 'AWS::Logs::LogGroup',
            Properties: {
                LogGroupName: cf.join(['/aws/lambda/', cf.stackName]),
                RetentionInDays: cf.ref('LogRetentionDays')
            }
        },
        PushRelayFunction: {
            Type: 'AWS::Lambda::Function',
            DependsOn: ['PushRelayLogs'],
            Properties: {
                FunctionName: cf.stackName,
                Description: 'Relay push notifications from enrolled CloudTAK servers to Firebase Cloud Messaging',
                Handler: 'index.handler',
                Runtime: 'nodejs26.x',
                MemorySize: 256,
                Timeout: 20,
                Role: cf.getAtt('PushRelayFunctionRole', 'Arn'),
                Environment: {
                    Variables: {
                        FIREBASE_SECRET: cf.ref('PushRelayFirebaseSecret'),
                        SERVER_TABLE: cf.ref('PushRelayServerTable')
                    }
                },
                Code: {
                    ZipFile: code
                }
            }
        },
        PushRelayFunctionRole: {
            Type: 'AWS::IAM::Role',
            Properties: {
                AssumeRolePolicyDocument: {
                    Version: '2012-10-17',
                    Statement: [{
                        Effect: 'Allow',
                        Principal: {
                            Service: ['lambda.amazonaws.com']
                        },
                        Action: ['sts:AssumeRole']
                    }]
                },
                Policies: [{
                    PolicyName: cf.stackName,
                    PolicyDocument: {
                        Version: '2012-10-17',
                        Statement: [{
                            Effect: 'Allow',
                            Action: ['secretsmanager:GetSecretValue'],
                            Resource: [cf.ref('PushRelayFirebaseSecret')]
                        },{
                            Effect: 'Allow',
                            Action: ['dynamodb:GetItem'],
                            Resource: [cf.getAtt('PushRelayServerTable', 'Arn')]
                        }]
                    }
                }],
                ManagedPolicyArns: [cf.join(['arn:', cf.partition, ':iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'])]
            }
        },
        PushRelayFunctionPermission: {
            Type: 'AWS::Lambda::Permission',
            Properties: {
                Action: 'lambda:InvokeFunction',
                FunctionName: cf.ref('PushRelayFunction'),
                Principal: 'apigateway.amazonaws.com',
                SourceArn: cf.join(['arn:', cf.partition, ':execute-api:', cf.region, ':', cf.accountId, ':', cf.ref('PushRelayApi'), '/*/POST/push'])
            }
        },

        PushRelayApi: {
            Type: 'AWS::ApiGatewayV2::Api',
            Properties: {
                Name: cf.stackName,
                DisableExecuteApiEndpoint: true,
                ProtocolType: 'HTTP'
            }
        },
        PushRelayApiIntegration: {
            Type: 'AWS::ApiGatewayV2::Integration',
            Properties: {
                ApiId: cf.ref('PushRelayApi'),
                IntegrationType: 'AWS_PROXY',
                IntegrationUri: cf.getAtt('PushRelayFunction', 'Arn'),
                PayloadFormatVersion: '2.0'
            }
        },
        PushRelayApiRoute: {
            Type: 'AWS::ApiGatewayV2::Route',
            Properties: {
                ApiId: cf.ref('PushRelayApi'),
                RouteKey: 'POST /push',
                Target: cf.join(['integrations/', cf.ref('PushRelayApiIntegration')])
            }
        },
        PushRelayApiStage: {
            Type: 'AWS::ApiGatewayV2::Stage',
            Properties: {
                ApiId: cf.ref('PushRelayApi'),
                AutoDeploy: true,
                StageName: '$default',
                DefaultRouteSettings: {
                    ThrottlingRateLimit: cf.ref('RateLimit'),
                    ThrottlingBurstLimit: cf.ref('BurstLimit')
                }
            }
        },
        PushRelayApiDomain: {
            Type: 'AWS::ApiGatewayV2::DomainName',
            Properties: {
                DomainName: domain,
                DomainNameConfigurations: [{
                    CertificateArn: cf.importValue(cf.join(['tak-vpc-', cf.ref('Environment'), '-acm'])),
                    EndpointType: 'REGIONAL'
                }]
            }
        },
        PushRelayApiMap: {
            Type: 'AWS::ApiGatewayV2::ApiMapping',
            Properties: {
                Stage: cf.ref('PushRelayApiStage'),
                DomainName: cf.ref('PushRelayApiDomain'),
                ApiId: cf.ref('PushRelayApi')
            }
        },
        PushRelayDNS: {
            Type: 'AWS::Route53::RecordSet',
            Properties: {
                HostedZoneId: cf.importValue(cf.join(['tak-vpc-', cf.ref('Environment'), '-hosted-zone-id'])),
                Type: 'A',
                Name: domain,
                Comment: cf.join(' ', [cf.stackName, 'Push Relay DNS Entry']),
                AliasTarget: {
                    DNSName: cf.getAtt('PushRelayApiDomain', 'RegionalDomainName'),
                    EvaluateTargetHealth: true,
                    HostedZoneId: cf.getAtt('PushRelayApiDomain', 'RegionalHostedZoneId')
                }
            }
        },

        /**
         * Relay alarms — notify the CloudTAK high urgency topic.
         */
        PushRelayErrorsAlarm: {
            Type: 'AWS::CloudWatch::Alarm',
            Properties: {
                AlarmName: cf.join('-', [cf.stackName, 'Errors', cf.region]),
                Namespace: 'AWS/Lambda',
                MetricName: 'Errors',
                ComparisonOperator: 'GreaterThanThreshold',
                Threshold: 0,
                EvaluationPeriods: 1,
                Statistic: 'Sum',
                Period: 300,
                AlarmActions: HIGH,
                TreatMissingData: 'notBreaching',
                Dimensions: [{
                    Name: 'FunctionName',
                    Value: cf.ref('PushRelayFunction')
                }]
            }
        },
        PushRelayThrottlesAlarm: {
            Type: 'AWS::CloudWatch::Alarm',
            Properties: {
                AlarmName: cf.join('-', [cf.stackName, 'Throttles', cf.region]),
                Namespace: 'AWS/Lambda',
                MetricName: 'Throttles',
                ComparisonOperator: 'GreaterThanThreshold',
                Threshold: 0,
                EvaluationPeriods: 1,
                Statistic: 'Sum',
                Period: 300,
                AlarmActions: HIGH,
                TreatMissingData: 'notBreaching',
                Dimensions: [{
                    Name: 'FunctionName',
                    Value: cf.ref('PushRelayFunction')
                }]
            }
        }
    },
    Outputs: {
        HostedURL: {
            Description: 'Hosted API Base',
            Export: {
                Name: cf.stackName
            },
            Value: cf.join(['https://', domain])
        },
        ServerTable: {
            Description: 'DynamoDB table of enrolled servers',
            Export: {
                Name: cf.join([cf.stackName, '-servers'])
            },
            Value: cf.ref('PushRelayServerTable')
        },
        FirebaseSecret: {
            Description: 'Secret holding the Firebase service account',
            Export: {
                Name: cf.join([cf.stackName, '-firebase'])
            },
            Value: cf.ref('PushRelayFirebaseSecret')
        }
    }
});
