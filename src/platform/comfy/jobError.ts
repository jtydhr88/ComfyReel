/** A failure reported by a machine's ComfyUI, with the machine it came from ('local' or a LAN instance id). */
export class JobError extends Error {
  constructor(message: string, readonly machine: string) {
    super(message)
  }
}

/** The machine a prompt id runs on: LAN prompt ids carry their instance. */
export const machineOf = (promptId: string) => (promptId.startsWith('srv:') ? promptId.split(':')[1] : 'local')
