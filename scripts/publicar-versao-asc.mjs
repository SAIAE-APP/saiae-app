// Prepara (e, se pedido, envia para revisão) uma versão do app na App Store pela
// API do App Store Connect: cria/ajusta a versão, anexa o build, grava o texto de
// "Novidades", troca os screenshots e confere a conta de demonstração.
//
// Uso: node scripts/publicar-versao-asc.mjs <status|preparar|enviar> <versao> <build>
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (arquivo .p8), ASC_APP_ID
// Arquivos: store/ios/<versao>/novidades.txt e store/ios/<versao>/{iphone-6.9,ipad-13}/*.png
//
// "status" só lê. "preparar" grava tudo, menos o envio. "enviar" faz o mesmo e
// manda para a revisão da Apple.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { createSign, createHash } from 'node:crypto'
import { join } from 'node:path'

const [acao, versao, build] = process.argv.slice(2)
const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, ASC_APP_ID } = process.env
if (!['status', 'preparar', 'enviar'].includes(acao) || !versao || !build || !ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_PATH || !ASC_APP_ID) {
  console.error('Uso: node scripts/publicar-versao-asc.mjs <status|preparar|enviar> <versao> <build>')
  process.exit(1)
}
const grava = acao !== 'status'

const API = 'https://api.appstoreconnect.apple.com/v1'
const chave = readFileSync(ASC_KEY_PATH, 'utf8')
const PASTA = join('store', 'ios', versao)
// 6,9" (1320x2868) entra no conjunto APP_IPHONE_67 da API; 13" no APP_IPAD_PRO_3GEN_129.
const CONJUNTOS = [
  { pasta: 'iphone-6.9', tipo: 'APP_IPHONE_67' },
  { pasta: 'ipad-13', tipo: 'APP_IPAD_PRO_3GEN_129' },
]
const EDITAVEIS = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']

function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const agora = Math.floor(Date.now() / 1000)
  const corpo = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: agora, exp: agora + 600, aud: 'appstoreconnect-v1' })}`
  const assinatura = createSign('SHA256').update(corpo).sign({ key: chave, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  return `${corpo}.${assinatura}`
}

async function api(metodo, caminho, corpo) {
  const r = await fetch(caminho.startsWith('http') ? caminho : `${API}${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  const texto = await r.text()
  if (!r.ok) throw new Error(`${metodo} ${caminho} -> ${r.status}\n${texto}`)
  return texto ? JSON.parse(texto) : null
}
const espera = (ms) => new Promise((s) => setTimeout(s, ms))

// 1. Versões existentes
const versoes = (await api('GET', `/apps/${ASC_APP_ID}/appStoreVersions?filter[platform]=IOS&limit=20`)).data
console.log('Versões no App Store Connect:')
for (const v of versoes) console.log(`  ${v.attributes.versionString}  ${v.attributes.appStoreState}`)
const jaPublicada = versoes.some((v) => ['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION'].includes(v.attributes.appStoreState))

let alvo = versoes.find((v) => v.attributes.versionString === versao)
const editavel = versoes.find((v) => EDITAVEIS.includes(v.attributes.appStoreState))
if (!alvo && editavel && grava) {
  console.log(`Versão editável ${editavel.attributes.versionString} vira ${versao}`)
  alvo = (await api('PATCH', `/appStoreVersions/${editavel.id}`, {
    data: { type: 'appStoreVersions', id: editavel.id, attributes: { versionString: versao } },
  })).data
} else if (!alvo && grava) {
  console.log(`Criando a versão ${versao}`)
  alvo = (await api('POST', '/appStoreVersions', {
    data: {
      type: 'appStoreVersions',
      attributes: { platform: 'IOS', versionString: versao },
      relationships: { app: { data: { type: 'apps', id: ASC_APP_ID } } },
    },
  })).data
}
if (!alvo) {
  console.log(`A versão ${versao} ainda não existe (status não cria nada).`)
} else {
  console.log(`Versão ${versao}: id ${alvo.id}, estado ${alvo.attributes.appStoreState}`)
}

// 2. Build
const builds = (await api('GET', `/builds?filter[app]=${ASC_APP_ID}&filter[version]=${build}&filter[preReleaseVersion.version]=${versao}&limit=1`)).data
let b = builds[0]
if (!b) {
  console.error(`Build ${versao} (${build}) não encontrado no App Store Connect.`)
  process.exit(1)
}
for (let i = 0; grava && b.attributes.processingState === 'PROCESSING' && i < 40; i++) {
  console.log('Build ainda em processamento na Apple; aguardando...')
  await espera(30000)
  b = (await api('GET', `/builds/${b.id}`)).data
}
console.log(`Build ${versao} (${build}): ${b.attributes.processingState}, criptografia não isenta: ${b.attributes.usesNonExemptEncryption}`)
if (grava && b.attributes.processingState !== 'VALID') {
  console.error('O build não está válido para anexar.')
  process.exit(1)
}
if (grava && b.attributes.usesNonExemptEncryption == null) {
  await api('PATCH', `/builds/${b.id}`, { data: { type: 'builds', id: b.id, attributes: { usesNonExemptEncryption: false } } })
  console.log('Exportação: marcado "só criptografia padrão".')
}
if (alvo && grava) {
  await api('PATCH', `/appStoreVersions/${alvo.id}/relationships/build`, { data: { type: 'builds', id: b.id } })
  console.log('Build anexado à versão.')
}

if (!alvo) process.exit(0)

// 3. Localizações: Novidades e screenshots
const locs = (await api('GET', `/appStoreVersions/${alvo.id}/appStoreVersionLocalizations`)).data
const novidadesArq = join(PASTA, 'novidades.txt')
const novidades = existsSync(novidadesArq) ? readFileSync(novidadesArq, 'utf8').trim() : ''
for (const loc of locs) {
  const idioma = loc.attributes.locale
  console.log(`\n[${idioma}] Novidades atuais: ${JSON.stringify(loc.attributes.whatsNew ?? null)}`)
  if (grava && novidades && jaPublicada) {
    await api('PATCH', `/appStoreVersionLocalizations/${loc.id}`, {
      data: { type: 'appStoreVersionLocalizations', id: loc.id, attributes: { whatsNew: novidades } },
    })
    console.log(`[${idioma}] Novidades gravadas.`)
  } else if (grava && novidades) {
    console.log(`[${idioma}] Primeira versão publicada: a Apple não aceita "Novidades", pulado.`)
  }

  const sets = (await api('GET', `/appStoreVersionLocalizations/${loc.id}/appScreenshotSets?include=appScreenshots&limit=50`))
  for (const c of CONJUNTOS) {
    const dir = join(PASTA, c.pasta)
    const arquivos = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.png')).sort() : []
    let set = sets.data.find((s) => s.attributes.screenshotDisplayType === c.tipo)
    const atuais = set?.relationships?.appScreenshots?.data?.length ?? 0
    console.log(`[${idioma}] ${c.tipo}: ${atuais} screenshot(s) hoje, ${arquivos.length} no repositório`)
    if (!grava || !arquivos.length) continue

    if (!set) {
      set = (await api('POST', '/appScreenshotSets', {
        data: {
          type: 'appScreenshotSets',
          attributes: { screenshotDisplayType: c.tipo },
          relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: loc.id } } },
        },
      })).data
    }
    for (const s of set.relationships?.appScreenshots?.data ?? []) await api('DELETE', `/appScreenshots/${s.id}`)

    const ids = []
    for (const nome of arquivos) {
      const caminho = join(dir, nome)
      const bytes = readFileSync(caminho)
      const shot = (await api('POST', '/appScreenshots', {
        data: {
          type: 'appScreenshots',
          attributes: { fileName: nome, fileSize: statSync(caminho).size },
          relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } },
        },
      })).data
      for (const op of shot.attributes.uploadOperations ?? []) {
        const headers = Object.fromEntries((op.requestHeaders ?? []).map((h) => [h.name, h.value]))
        const r = await fetch(op.url, { method: op.method, headers, body: bytes.subarray(op.offset, op.offset + op.length) })
        if (!r.ok) throw new Error(`Falha ao enviar ${nome} (${r.status})`)
      }
      await api('PATCH', `/appScreenshots/${shot.id}`, {
        data: {
          type: 'appScreenshots', id: shot.id,
          attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(bytes).digest('hex') },
        },
      })
      ids.push(shot.id)
    }
    // Espera a Apple processar e confere que nenhum foi recusado.
    for (const id of ids) {
      for (let i = 0; i < 30; i++) {
        const st = (await api('GET', `/appScreenshots/${id}`)).data.attributes.assetDeliveryState
        if (st?.state === 'COMPLETE') break
        if (st?.state === 'FAILED') throw new Error(`Screenshot recusado: ${JSON.stringify(st.errors)}`)
        await espera(5000)
      }
    }
    await api('PATCH', `/appScreenshotSets/${set.id}/relationships/appScreenshots`, {
      data: ids.map((id) => ({ type: 'appScreenshots', id })),
    })
    console.log(`[${idioma}] ${c.tipo}: ${ids.length} screenshot(s) enviados na ordem.`)
  }
}

// 4. Conta de demonstração (só mostra o login, nunca a senha)
try {
  const rev = (await api('GET', `/appStoreVersions/${alvo.id}/appStoreReviewDetail`)).data
  const a = rev?.attributes ?? {}
  console.log(`\nRevisão: conta demo exigida=${a.demoAccountRequired}, login=${a.demoAccountName ?? '(vazio)'}, senha preenchida=${Boolean(a.demoAccountPassword)}, contato=${a.contactEmail ?? '(vazio)'}`)
} catch {
  console.log('\nRevisão: a versão ainda não tem "App Review Information" preenchida.')
}

// 5. Envio para revisão
if (acao === 'enviar') {
  const abertas = (await api('GET', `/reviewSubmissions?filter[app]=${ASC_APP_ID}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data
  const sub = abertas[0] ?? (await api('POST', '/reviewSubmissions', {
    data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: ASC_APP_ID } } } },
  })).data
  try {
    await api('POST', '/reviewSubmissionItems', {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } },
          appStoreVersion: { data: { type: 'appStoreVersions', id: alvo.id } },
        },
      },
    })
  } catch (e) {
    if (!String(e.message).includes('409')) throw e
    console.log('A versão já estava nesse envio.')
  }
  await api('PATCH', `/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } })
  console.log(`\nEnviado para revisão da Apple (envio ${sub.id}).`)
}
