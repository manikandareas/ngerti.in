import { closeDb, connectDb } from '@/lib/db'
import { setupKnowledge } from '@/lib/knowledge/store'

try {
  await connectDb()
  await setupKnowledge()
  console.log('Team knowledge vector index is queryable.')
} finally {
  await closeDb()
}
