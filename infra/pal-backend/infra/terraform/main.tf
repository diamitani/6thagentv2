# PAL agent backend: Vercel (studio) + Cloudflare (Agents SDK worker + R2) + Supabase (Postgres + Auth).
# Usage: see README.md. Secrets only come in through variables; nothing sensitive is committed.

provider "cloudflare" {
  api_token = var.cloudflare_api_token
}
provider "supabase" {
  access_token = var.supabase_access_token
}
provider "vercel" {
  api_token = var.vercel_api_token
  team      = var.vercel_team_id
}

locals {
  worker_name = "${var.agent_slug}-agent"
  bucket_name = "${var.agent_slug}-files"
}

# ---------- generated secrets ----------
resource "random_password" "db" {
  length  = 32
  special = false
}
resource "random_password" "shared_secret" {
  length  = 48
  special = false
}
resource "random_bytes" "encryption_key" {
  length = 32
}

# ---------- Supabase ----------
resource "supabase_project" "this" {
  organization_id   = var.supabase_organization_id
  name              = var.agent_slug
  database_password = random_password.db.result
  region            = var.supabase_region
  lifecycle {
    ignore_changes = [database_password]
  }
}

data "supabase_apikeys" "this" {
  project_ref = supabase_project.this.id
}

locals {
  supabase_url = "https://${supabase_project.this.id}.supabase.co"
}

# ---------- Cloudflare R2 ----------
resource "cloudflare_r2_bucket" "files" {
  account_id = var.cloudflare_account_id
  name       = local.bucket_name
  location   = var.r2_location
}

# ---------- Cloudflare Worker (Agents SDK, one Durable Object per workspace) ----------
resource "cloudflare_workers_script" "agent" {
  account_id          = var.cloudflare_account_id
  script_name         = local.worker_name
  content_file        = var.worker_bundle_path
  content_sha256      = try(filesha256(var.worker_bundle_path), null)
  main_module         = "index.js"
  compatibility_date  = "2026-11-01"
  compatibility_flags = ["nodejs_compat"]

  migrations = {
    new_tag            = "v1"
    new_sqlite_classes = ["PalAgent"]
  }

  observability = {
    enabled = true
  }

  bindings = [
    { name = "PalAgent", type = "durable_object_namespace", class_name = "PalAgent" },
    { name = "FILES", type = "r2_bucket", bucket_name = cloudflare_r2_bucket.files.name },
    { name = "AGENT_SLUG", type = "plain_text", text = var.agent_slug },
    { name = "ALLOWED_ORIGINS", type = "plain_text", text = "https://${var.agent_slug}-studio.vercel.app,http://localhost:3000" },
    { name = "SUPABASE_URL", type = "plain_text", text = local.supabase_url },
    { name = "DEFAULT_MODEL", type = "plain_text", text = var.default_model },
    { name = "CREDITS_BASE_URL", type = "plain_text", text = var.credits_base_url },
    { name = "AGENT_SHARED_SECRET", type = "secret_text", text = random_password.shared_secret.result },
    { name = "AGENT_ENCRYPTION_KEY", type = "secret_text", text = random_bytes.encryption_key.base64 },
    { name = "SUPABASE_SERVICE_ROLE_KEY", type = "secret_text", text = data.supabase_apikeys.this.service_role_key },
    { name = "COMPOSIO_API_KEY", type = "secret_text", text = var.composio_api_key },
    { name = "CREDITS_PROVIDER_API_KEY", type = "secret_text", text = var.credits_provider_api_key },
  ]
}

resource "cloudflare_workers_script_subdomain" "agent" {
  account_id  = var.cloudflare_account_id
  script_name = cloudflare_workers_script.agent.script_name
  enabled     = true
}

locals {
  agent_url = "https://${local.worker_name}.${var.workers_dev_subdomain}.workers.dev"
}

# ---------- Vercel (studio) ----------
resource "vercel_project" "studio" {
  name           = "${var.agent_slug}-studio"
  framework      = "nextjs"
  root_directory = "apps/studio"
  git_repository = var.github_repo == null ? null : {
    type              = "github"
    repo              = var.github_repo
    production_branch = "main"
  }
}

resource "vercel_project_environment_variables" "studio" {
  project_id = vercel_project.studio.id
  variables = [
    { key = "AGENT_URL", value = local.agent_url, target = ["production", "preview", "development"] },
    { key = "AGENT_SHARED_SECRET", value = random_password.shared_secret.result, target = ["production", "preview"], sensitive = true },
    { key = "NEXT_PUBLIC_SUPABASE_URL", value = local.supabase_url, target = ["production", "preview", "development"] },
    { key = "NEXT_PUBLIC_SUPABASE_ANON_KEY", value = data.supabase_apikeys.this.anon_key, target = ["production", "preview", "development"] },
    { key = "SUPABASE_SERVICE_ROLE_KEY", value = data.supabase_apikeys.this.service_role_key, target = ["production", "preview"], sensitive = true },
    { key = "STUDIO_ADMIN_EMAILS", value = var.studio_admin_emails, target = ["production", "preview", "development"] },
  ]
}
