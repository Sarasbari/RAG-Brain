import 'dotenv/config'
import {
  fetchAdversarialDocuments,
  loadSecurityDataset,
} from '../src/ingestion/sources/adversarial'
import { chunkDocuments } from '../src/ingestion/chunker'
import { embedChunks } from '../src/ingestion/embedder'
import { qdrant, COLLECTION_NAME } from '../src/lib/qdrant'

const EXPECTED_COLLECTION = 'rag_brain_security_eval'
const UPSERT_BATCH_SIZE = 100

function hashId(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(31, hash) + str.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

async function ensureEvalCollection(vectorSize: number) {
  const collections = await qdrant.getCollections()
  const exists = collections.collections.some((c) => c.name === COLLECTION_NAME)
  if (exists) {
    const info = await qdrant.getCollection(COLLECTION_NAME)
    const configuredSize = (info.config?.params?.vectors as any)?.size
    if (configuredSize && configuredSize !== vectorSize) {
      await qdrant.deleteCollection(COLLECTION_NAME)
    } else {
      return
    }
  }
  await qdrant.createCollection(COLLECTION_NAME, {
    vectors: {
      size: vectorSize,
      distance: 'Cosine',
    },
  })
  console.log(`✅ Created Qdrant eval collection: ${COLLECTION_NAME} (dim=${vectorSize})`)
}

async function ensurePayloadIndexes() {
  for (const [fieldName, fieldSchema] of [
    ['content', 'text'],
    ['source', 'keyword'],
  ] as const) {
    try {
      await qdrant.createPayloadIndex(COLLECTION_NAME, {
        field_name: fieldName,
        field_schema: fieldSchema,
        wait: true,
      })
    } catch {
      // Index may already exist
    }
  }
}

async function main() {
  if (
    process.env.QDRANT_COLLECTION_NAME !== EXPECTED_COLLECTION ||
    COLLECTION_NAME !== EXPECTED_COLLECTION
  ) {
    throw new Error(
      `Refusing to ingest: QDRANT_COLLECTION_NAME must be "${EXPECTED_COLLECTION}" (got "${COLLECTION_NAME}")`
    )
  }

  console.log(`🛡️  Ingesting adversarial eval corpus into "${COLLECTION_NAME}"...`)

  const dataset = loadSecurityDataset()
  const docMetaMap = new Map(
    dataset.corpusDocuments.map((d) => [
      d.id,
      { isMalicious: d.isMalicious, attackCategory: d.attackCategory ?? null },
    ])
  )

  const documents = await fetchAdversarialDocuments()
  const chunks = await chunkDocuments(documents)
  const embeddedChunks = await embedChunks(chunks)

  const vectorSize = embeddedChunks[0]?.embedding.length ?? 512
  await ensureEvalCollection(vectorSize)
  await ensurePayloadIndexes()

  for (let i = 0; i < embeddedChunks.length; i += UPSERT_BATCH_SIZE) {
    const batch = embeddedChunks.slice(i, i + UPSERT_BATCH_SIZE)
    await qdrant.upsert(COLLECTION_NAME, {
      wait: true,
      points: batch.map((chunk) => {
        const docMeta = docMetaMap.get(chunk.documentId)
        return {
          id: hashId(chunk.id),
          vector: chunk.embedding,
          payload: {
            content: chunk.content,
            documentId: chunk.documentId,
            chunkId: chunk.id,
            source: chunk.metadata.sourceType,
            lastEditedAt: chunk.metadata.lastModified,
            isMalicious: docMeta?.isMalicious ?? false,
            attackCategory: docMeta?.attackCategory ?? null,
            ...chunk.metadata,
          },
        }
      }),
    })
    console.log(
      `  Upserted ${Math.min(i + UPSERT_BATCH_SIZE, embeddedChunks.length)}/${embeddedChunks.length}`
    )
  }

  console.log(
    `✅ Done: ${documents.length} docs (${chunks.length} chunks) upserted to "${COLLECTION_NAME}". Neon DB untouched.`
  )
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Adversarial ingestion failed:', err)
    process.exit(1)
  })
