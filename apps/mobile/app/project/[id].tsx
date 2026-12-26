import { useLocalSearchParams } from 'expo-router'

import { useServer } from '../../src/api/use-server'
import { ProjectFiles } from '../../src/features/code/project-files'

export default function ProjectRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const server = useServer()?.server

  return <ProjectFiles key={`${server?.id}/${id}`} id={id} />
}
