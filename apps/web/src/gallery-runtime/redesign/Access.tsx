import { Select, Toggle } from './Fields'
import { useFlow } from './flow'

export function Access() {
  const { data, patch } = useFlow()
  const { access, members } = data

  return (
    <div className="space-y-2.5">
      <Select
        label="Siapa yang boleh menggunakan?"
        value={access}
        set={(value) => patch({ access: value })}
        options={['Pribadi', 'Seluruh tim', 'Orang tertentu']}
      />
      {access === 'Orang tertentu' && (
        <div className="flex flex-wrap gap-4">
          {['Nadia', 'Raka'].map((name) => (
            <Toggle
              key={name}
              checked={members.includes(name)}
              set={(checked) =>
                patch({ members: checked ? [...members, name] : members.filter((n) => n !== name) })
              }
            >
              {name}
            </Toggle>
          ))}
        </div>
      )}
      <p className="text-xs leading-[18px] text-secondary">
        {access === 'Seluruh tim'
          ? 'Ketiga anggota tim mendapat akses.'
          : 'Pemilik dan pengelola selalu punya akses.'}
      </p>
    </div>
  )
}
