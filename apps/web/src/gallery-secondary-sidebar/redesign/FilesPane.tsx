import { FilesPane as ActualFilesPane } from '../../components/secondary-sidebar/FilesPane'
import { TEAM } from '../fixtures'
export function FilesPane({ sessionId }: { sessionId: string }) { return <ActualFilesPane teamId={TEAM} sessionId={sessionId} onOpenConversation={() => {}} /> }
