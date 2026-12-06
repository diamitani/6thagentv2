output "agent_url" {
  description = "Cloudflare Worker URL (agent runtime)."
  value       = local.agent_url
}
output "studio_project" {
  description = "Vercel project name. First deploy: push to the linked repo or `vercel deploy --prod` from apps/studio."
  value       = vercel_project.studio.name
}
output "studio_url" {
  value = "https://${vercel_project.studio.name}.vercel.app"
}
output "supabase_url" {
  value = local.supabase_url
}
output "supabase_project_ref" {
  description = "Use with `supabase link --project-ref` then `supabase db push` to apply supabase/migrations."
  value       = supabase_project.this.id
}
output "r2_bucket" {
  value = cloudflare_r2_bucket.files.name
}
