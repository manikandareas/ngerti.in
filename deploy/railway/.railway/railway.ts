import { readFileSync } from 'node:fs'
import { defineRailway, image, project, service, volume } from 'railway/iac'
import { required, optional, domain } from './inputs.ts'

// Same bootstrap as the Helm chart, except Mongo also listens on IPv6 for Railway's private network.
const bootstrap = (file: string, shell: string) => {
  const script = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  return `${shell} -c '${script.replaceAll("'", "'\\''")}'`
}

export default defineRailway(() => {
  const apiDomain = domain('API_DOMAIN')
  const storageDomain = domain('STORAGE_DOMAIN')
  const mongoPassword = required('MONGO_PASSWORD')
  const storageSecret = required('STORAGE_SECRET')
  const mongoData = volume('mongo-data', { region: 'us-west2', sizeMB: 10240 })
  const storageData = volume('storage-data', { region: 'us-west2', sizeMB: 10240 })
  const mongo = service('mongo', {
    source: image('mongo:8.0.32'),
    start: bootstrap('mongo.sh', '/bin/bash'),
    replicas: { 'us-west2': 1 },
    deploy: { restartPolicyType: 'ALWAYS' },
    volumeMounts: { '/data': mongoData },
    env: {
      // Kernel 6.19+: let glibc own rseq so tcmalloc skips per-CPU caches (SERVER-121912).
      GLIBC_TUNABLES: 'glibc.pthread.rseq=1',
      // Stable replica identity across container replacement; clients use directConnection.
      NGERTIIN_MONGO_HOST: 'localhost',
      MONGO_INITDB_ROOT_USERNAME: 'ngertiin',
      MONGO_INITDB_ROOT_PASSWORD: mongoPassword,
    },
  })
  const storage = service('storage', {
    source: image('rustfs/rustfs:1.0.0'),
    start: bootstrap('storage.sh', '/bin/sh'),
    replicas: { 'us-west2': 1 },
    deploy: { restartPolicyType: 'ALWAYS' },
    healthcheck: '/health',
    domains: [{ domain: storageDomain, port: 9000 }],
    volumeMounts: { '/data': storageData },
    env: {
      PORT: '9000',
      RUSTFS_ADDRESS: '[::]:9000',
      // Railway volumes are root-owned; the agent remains non-root in its own project.
      RAILWAY_RUN_UID: '0',
      RUSTFS_ACCESS_KEY: 'ngertiin',
      RUSTFS_SECRET_KEY: storageSecret,
      S3_ACCESS_KEY: 'ngertiin',
      S3_SECRET_KEY: storageSecret,
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      BUCKETS: 'ngertiin-file-transfers ngertiin-skills',
    },
  })
  const backend = service('backend', {
    source: image(required('NGERTIIN_BACKEND_IMAGE')),
    replicas: { 'us-west2': 1 },
    deploy: { restartPolicyType: 'ALWAYS' },
    healthcheck: '/health/ready',
    healthcheckTimeout: 300,
    domains: [{ domain: apiDomain, port: 3000 }],
    env: {
      NODE_ENV: 'production',
      PORT: '3000',
      MONGODB_URI: `mongodb://ngertiin:${encodeURIComponent(mongoPassword)}@\${{mongo.RAILWAY_PRIVATE_DOMAIN}}:27017/ngertiin?authSource=admin&replicaSet=rs0&directConnection=true`,
      MONGODB_DB: 'ngertiin',
      NGERTIIN_JWT_SECRET: required('JWT_SECRET'),
      NGERTIIN_AUTH_BASE_URL: `https://${apiDomain}`,
      NGERTIIN_BACKEND_URL: `https://${apiDomain}`,
      NGERTIIN_PUBLIC_BACKEND_URL: `https://${apiDomain}`,
      // Optional: without a key, email sign-in is off and `ngertiin-admin` issues codes.
      ...(optional('RESEND_API_KEY') && {
        RESEND_API_KEY: required('RESEND_API_KEY'),
        NGERTIIN_EMAIL_FROM: required('NGERTIIN_EMAIL_FROM'),
      }),
      ATLAS_REDIS_ENABLED: 'false',
      NGERTIIN_FILE_TRANSFER_S3_BUCKET: 'ngertiin-file-transfers',
      NGERTIIN_FILE_TRANSFER_S3_REGION: 'us-east-1',
      NGERTIIN_FILE_TRANSFER_S3_ENDPOINT: `https://${storageDomain}`,
      NGERTIIN_FILE_TRANSFER_S3_ACCESS_KEY_ID: 'ngertiin',
      NGERTIIN_FILE_TRANSFER_S3_SECRET_ACCESS_KEY: storageSecret,
      ATLAS_SKILLS_BUCKET: 'ngertiin-skills',
      ATLAS_SKILLS_S3_REGION: 'us-east-1',
      ATLAS_SKILLS_S3_ENDPOINT: `https://${storageDomain}`,
      ATLAS_SKILLS_S3_ACCESS_KEY_ID: 'ngertiin',
      ATLAS_SKILLS_S3_SECRET_ACCESS_KEY: storageSecret,
    },
  })
  return project('ngertiin-data', { resources: [mongo, storage, backend, mongoData, storageData] })
})
