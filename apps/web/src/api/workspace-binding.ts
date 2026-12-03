export type WorkspaceBinding = {
  path: string
  computer: { ownerId: string; deviceId: string }
  workspaceId?: string
}
export const workspaceBindingKey = (binding: WorkspaceBinding) =>
  JSON.stringify([
    binding.computer.ownerId,
    binding.computer.deviceId,
    binding.workspaceId ?? null,
    binding.path,
  ])
