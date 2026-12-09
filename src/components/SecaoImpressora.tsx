import { useState, type ReactNode } from 'react'
import { useRascunho, useSalvarBarraca } from '../hooks/useSalvarBarraca'
import { ErroSalvar } from './BotaoSalvarCampo'
import { enviarViaSerial, serialDoNavegador, type SerialWeb } from '../lib/impressoraWeb'
import {
  bytesDeTeste,
  dispositivosPareados,
  descreverErroImpressao,
  impressoraSuportada,
  imprimirTeste,
} from '../lib/impressoraTermica'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Chip } from './ui/Chip'
import { Icone } from './ui/Icone'
import { Radio } from './ui/Radio'
import { Toggle } from './ui/Toggle'
import { BottomSheet } from './ui/BottomSheet'
import type { Barraca, LarguraPapel } from '../types/database'
import type { PrinterDevice } from '@devlas/capacitor-thermal-printer'

const LARGURAS: { valor: LarguraPapel; rotulo: string }[] = [
  { valor: '58mm', rotulo: '58mm' },
  { valor: '80mm', rotulo: '80mm' },
]

function RotuloSecao({ icone, children }: { icone?: string; children: ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-1.5 font-mesa-sans text-xs font-semibold uppercase tracking-wider text-mesa-text-secondary">
      {icone && <Icone nome={icone} size={14} />}
      {children}
    </h2>
  )
}

function AvisoInline({ children, tom = 'aviso' }: { children: ReactNode; tom?: 'aviso' | 'erro' }) {
  const classes =
    tom === 'erro'
      ? 'border-mesa-error-500 bg-mesa-error-50 text-mesa-error-700 dark:bg-mesa-error-500/15'
      : 'border-mesa-warning-500 bg-mesa-warning-50 text-mesa-warning-700 dark:bg-mesa-warning-500/15'

  return (
    <p className={`mb-3 flex items-start gap-2 rounded-mesa-md border-l-[3px] p-3 text-sm font-medium ${classes}`}>
      <Icone nome={tom === 'erro' ? 'error' : 'warning'} size={16} className="mt-0.5" />
      {children}
    </p>
  )
}

/** Lista de impressoras Bluetooth já pareadas no Android — o plugin não
 * descobre dispositivo novo, o dono pareia antes pelo Bluetooth do sistema
 * (mesmo MVP descrito no plano: sem descoberta/pareamento dentro do app). */
function BottomSheetEscolherImpressora({
  open,
  onClose,
  enderecoAtual,
  onEscolher,
}: {
  open: boolean
  onClose: () => void
  enderecoAtual: string | null
  onEscolher: (dispositivo: PrinterDevice) => void
}) {
  const [dispositivos, setDispositivos] = useState<PrinterDevice[]>([])
  const [buscando, setBuscando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [buscou, setBuscou] = useState(false)

  async function buscar() {
    setBuscando(true)
    setErro(null)
    try {
      const lista = await dispositivosPareados()
      setDispositivos(lista)
      setBuscou(true)
    } catch (e) {
      setErro(`Não foi possível listar os dispositivos pareados. ${descreverErroImpressao(e)}`)
    }
    setBuscando(false)
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      aria-label="Escolher impressora"
    >
      <h2 className="text-lg font-semibold text-mesa-text-primary">Escolher impressora</h2>
      <p className="mt-1 text-sm text-mesa-text-secondary">
        Pareie a impressora no Bluetooth do Android primeiro, depois toque em buscar.
      </p>

      {erro && (
        <div className="mt-3">
          <AvisoInline tom="erro">{erro}</AvisoInline>
        </div>
      )}

      <Button
        variant="outline"
        size="md"
        icon={<Icone nome="bluetooth_searching" size={16} />}
        loading={buscando}
        onClick={buscar}
        className="mt-4 w-full"
      >
        Buscar impressoras pareadas
      </Button>

      {buscou && dispositivos.length === 0 && !erro && (
        <p className="mt-4 text-sm text-mesa-text-secondary">
          Nenhum dispositivo pareado encontrado. Pareie a impressora no Bluetooth do Android e busque de novo.
        </p>
      )}

      {dispositivos.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1 divide-y divide-mesa-border-subtle">
          {dispositivos.map((dispositivo) => (
            <li key={dispositivo.address} className="py-1">
              <Radio
                checked={dispositivo.address === enderecoAtual}
                onChange={() => onEscolher(dispositivo)}
                value={dispositivo.address ?? ''}
                label={dispositivo.name || dispositivo.address || 'Dispositivo sem nome'}
              />
            </li>
          ))}
        </ul>
      )}

      <Button variant="ghost" size="md" onClick={onClose} className="mt-6 w-full">
        Fechar
      </Button>
    </BottomSheet>
  )
}

/** No navegador só existe o teste de impressão (Web Serial), para validar aparelho e
 * impressora antes de ligar a impressão de pedidos no web. */
function TesteImpressoraWeb({ barraca, serial }: { barraca: Barraca; serial: SerialWeb }) {
  const [testando, setTestando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<string | null>(null)

  async function testar() {
    setTestando(true)
    setErro(null)
    setResultado(null)
    try {
      const porta = await enviarViaSerial(serial, bytesDeTeste(barraca.impressora_largura_papel, barraca.nome))
      setResultado(
        porta === 'lembrada'
          ? 'Teste enviado para a impressora já autorizada.'
          : 'Teste enviado para a impressora que você escolheu.',
      )
    } catch (e) {
      const causa = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
      setErro(`Não foi possível imprimir. [${causa}]`)
    }
    setTestando(false)
  }

  return (
    <section>
      <RotuloSecao icone="print">Impressora no navegador (teste)</RotuloSecao>
      <Card>
        <p className="text-sm text-mesa-text-secondary">
          Pareie a impressora no Bluetooth do aparelho, toque no botão e escolha a impressora na lista. Por enquanto só
          o teste funciona no navegador; comandas continuam saindo pelo app Android.
        </p>
        <div role="status">
          {erro && (
            <div className="mt-4">
              <AvisoInline tom="erro">{erro}</AvisoInline>
            </div>
          )}
          {resultado && <p className="mt-4 text-sm text-mesa-text-primary">{resultado}</p>}
        </div>
        <Button
          variant="outline"
          size="md"
          icon={<Icone nome="print" size={16} />}
          loading={testando}
          onClick={testar}
          className="mt-4 w-full"
        >
          Imprimir teste
        </Button>
      </Card>
    </section>
  )
}

/** Configuração da impressora térmica (CLAUDE.md, roadmap): impressão de
 * cupom fica fora de escopo standalone até existir essa aba — aqui só a
 * conexão/teste, nenhum botão de imprimir pedido/nota ainda (fase futura,
 * decisão de produto separada). Suporte é Android-only: o app não tem pasta
 * ios/, e impressão térmica Bluetooth exige plugin nativo (Web Bluetooth do
 * navegador só fala BLE, a maioria das térmicas baratas usa Bluetooth
 * clássico/SPP). No navegador com Web Serial aparece só o teste acima; sem ela
 * a seção some por completo. */
export function SecaoImpressora({ barraca }: { barraca: Barraca }) {
  const habilitadaR = useRascunho(barraca.impressora_habilitada)
  const larguraR = useRascunho(barraca.impressora_largura_papel)
  const habilitada = habilitadaR.valor
  const largura = larguraR.valor
  const endereco = barraca.impressora_endereco
  const nomeDispositivo = barraca.impressora_nome
  const salvarHabilitada = useSalvarBarraca(barraca)
  const salvarLargura = useSalvarBarraca(barraca)
  const salvarDispositivo = useSalvarBarraca(barraca)
  const [sheetAberto, setSheetAberto] = useState(false)
  const [testando, setTestando] = useState(false)
  const [erroTeste, setErroTeste] = useState<string | null>(null)
  const [sucessoTeste, setSucessoTeste] = useState(false)

  if (!impressoraSuportada()) {
    // iOS e outros apps nativos não têm Web Serial, então caem no null.
    const serial = serialDoNavegador()
    return serial ? <TesteImpressoraWeb barraca={barraca} serial={serial} /> : null
  }

  async function alternarHabilitada(valor: boolean) {
    habilitadaR.definir(valor)
    await salvarHabilitada.salvar({ impressora_habilitada: valor })
    // sucesso: o cache já tem o valor novo; falha: volta pro que está no banco
    habilitadaR.descartar()
  }

  async function escolherLargura(valor: LarguraPapel) {
    larguraR.definir(valor)
    await salvarLargura.salvar({ impressora_largura_papel: valor })
    larguraR.descartar()
  }

  async function escolherDispositivo(dispositivo: PrinterDevice) {
    setSheetAberto(false)
    setSucessoTeste(false)
    setErroTeste(null)
    await salvarDispositivo.salvar({
      impressora_endereco: dispositivo.address ?? null,
      impressora_nome: dispositivo.name ?? null,
    })
  }

  async function testar() {
    if (!endereco) return
    setTestando(true)
    setErroTeste(null)
    setSucessoTeste(false)
    try {
      await imprimirTeste({ endereco, largura, nomeBarraca: barraca.nome })
      setSucessoTeste(true)
    } catch (erro) {
      setErroTeste(descreverErroImpressao(erro))
    }
    setTestando(false)
  }

  return (
    <section>
      <RotuloSecao icone="print">Impressora térmica</RotuloSecao>
      <Card>
        <div className="flex items-center justify-between gap-3">
          <span className="text-base text-mesa-text-primary">Impressora habilitada</span>
          <Toggle checked={habilitada} onChange={alternarHabilitada} aria-label="Impressora habilitada" />
        </div>
        <ErroSalvar erro={salvarHabilitada.erro} className="mt-2" />

        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-mesa-text-primary">Largura do papel</p>
          <div className="flex flex-wrap gap-1.5">
            {LARGURAS.map((l) => (
              <Chip key={l.valor} checked={largura === l.valor} onClick={() => escolherLargura(l.valor)}>
                {l.rotulo}
              </Chip>
            ))}
          </div>
          <ErroSalvar erro={salvarLargura.erro} className="mt-2" />
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 rounded-mesa-md border border-mesa-border-subtle p-3">
          <div className="min-w-0">
            <p className="text-sm text-mesa-text-primary">Dispositivo</p>
            <p className="truncate text-xs text-mesa-text-secondary">
              {nomeDispositivo || endereco || 'Nenhuma impressora selecionada'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSheetAberto(true)}>
            {endereco ? 'Trocar' : 'Escolher'}
          </Button>
        </div>

        <ErroSalvar erro={salvarDispositivo.erro} className="mt-2" />

        {erroTeste && (
          <div className="mt-4">
            <AvisoInline tom="erro">{erroTeste}</AvisoInline>
          </div>
        )}

        <Button
          variant="outline"
          size="md"
          icon={<Icone nome="print" size={16} />}
          loading={testando}
          disabled={!endereco}
          onClick={testar}
          className="mt-4 w-full"
        >
          {sucessoTeste ? 'Teste enviado!' : 'Imprimir teste'}
        </Button>
      </Card>

      <BottomSheetEscolherImpressora
        open={sheetAberto}
        onClose={() => setSheetAberto(false)}
        enderecoAtual={endereco}
        onEscolher={escolherDispositivo}
      />
    </section>
  )
}
