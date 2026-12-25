import { isDestructive } from './decisions'

test.each([
  'rm -rf build',
  'psql -c "DROP TABLE users"',
  'git push --force origin main',
  'git push -f',
  'git reset --hard HEAD~3',
  'kubectl delete pod x',
  'terraform destroy',
  'npm test && rm -r dist',
])('%s is destructive', (command) => expect(isDestructive(command)).toBe(true))

test.each(['npm run migrate', 'git push origin feature', 'ls confirm', 'cat drop-off.md'])(
  '%s is not',
  (command) => expect(isDestructive(command)).toBe(false),
)

// How runtimes really write them: inside a shell, a quote, a path or a subshell.
test.each([
  `bash -lc "rm -rf build"`,
  `ssh host 'rm -rf /srv'`,
  '/bin/rm -rf build',
  'echo $(rm x)',
  'cd build\nrm -rf .',
  'sudo rm x',
  'find . -name "*.log" -exec rm {} +',
  'ls | xargs rm -f',
  'psql -c "TRUNCATE users"',
  `psql -c 'delete from users'`,
  'docker volume rm data',
  'docker rm -f web',
  'git push origin main --force-with-lease',
  'git clean -fdx',
  'git branch -D old',
  'gh repo delete me/x --yes',
  'aws ec2 terminate-instances --instance-ids i',
  'find . -name "*.log" -delete',
  'docker compose down -v',
  'docker system prune -af',
  'git push origin +main',
  'git push origin --delete feature',
  'git push origin :feature',
  'git restore src',
  'git checkout -- .',
  'git stash drop',
  'helm uninstall web',
  'redis-cli FLUSHALL',
  'npx prisma migrate reset',
])('%s is destructive too', (command) => expect(isDestructive(command)).toBe(true))

test.each([
  'docker run --rm node:24 npm test',
  'docker compose up -d',
  'docker compose down',
  'git checkout main',
  'git stash',
  'git push origin HEAD:main',
  'npx prisma migrate deploy',
  'git commit -m "add form"',
  'git add src/rm.ts',
  'npm run format',
  'git push -u origin feat/f',
  'git reset HEAD~1',
  'git branch -a',
  'terraform plan',
  'kubectl get pods',
  'gh pr create --fill',
  'npm run add',
  'cat undelete.sql',
  'psql -c "SELECT * FROM drops"',
  'git log --format=%h',
  'pnpm dlx dd-trace',
])('%s is ordinary', (command) => expect(isDestructive(command)).toBe(false))
