# ---------- identity ----------
variable "agent_slug" {
  description = "Kebab-case agent slug (set by create-agent). Names the Worker, R2 bucket, Supabase and Vercel projects."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$", var.agent_slug))
    error_message = "agent_slug must be lowercase letters, numbers and dashes (3-42 chars)."
  }
}

# ---------- Cloudflare ----------
variable "cloudflare_api_token" {
  description = "Cloudflare API token with Workers Scripts:Edit, Workers R2 Storage:Edit, Account Settings:Read."
  type        = string
  sensitive   = true
}
variable "cloudflare_account_id" {
  type = string
}
variable "workers_dev_subdomain" {
  description = "Your account's workers.dev subdomain (the <name> in <worker>.<name>.workers.dev; Workers dashboard > Settings)."
  type        = string
}
variable "r2_location" {
  description = "R2 location hint (wnam, enam, weur, eeur, apac, oc)."
  type        = string
  default     = "enam"
}
variable "worker_bundle_path" {
  description = "Bundled worker produced by `npm --prefix apps/agent run build` (wrangler --dry-run --outdir)."
  type        = string
  default     = "../../apps/agent/.wrangler/dry-run/index.js"
}
variable "default_model" {
  type    = string
  default = "gpt-4.1-mini"
}
variable "credits_base_url" {
  description = "OpenAI-compatible endpoint used ONLY for prepaid-credit workspaces (e.g. OpenRouter)."
  type        = string
  default     = "https://openrouter.ai/api/v1"
}

# ---------- Supabase ----------
variable "supabase_access_token" {
  description = "Supabase personal access token (Management API)."
  type        = string
  sensitive   = true
}
variable "supabase_organization_id" {
  type = string
}
variable "supabase_region" {
  type    = string
  default = "us-east-1"
}

# ---------- Vercel ----------
variable "vercel_api_token" {
  type      = string
  sensitive = true
}
variable "vercel_team_id" {
  description = "Vercel team id (e.g. Diamitani Industries). Null = personal account."
  type        = string
  default     = null
}
variable "github_repo" {
  description = "Optional owner/repo to link the Vercel project to for git deploys (root directory apps/studio)."
  type        = string
  default     = null
}

# ---------- app secrets (never committed; pass via TF_VAR_* or a git-ignored *.auto.tfvars) ----------
variable "composio_api_key" {
  type      = string
  sensitive = true
  default   = ""
}
variable "credits_provider_api_key" {
  description = "Platform key for prepaid-credit routing. Top it up ONLY from cleared customer payments; leave empty to run BYOK-only."
  type        = string
  sensitive   = true
  default     = ""
}
variable "studio_admin_emails" {
  description = "Comma-separated emails allowed into the studio admin pages."
  type        = string
  default     = ""
}
