# Every selector in rendered Kubernetes files must find a pod. A network policy or service that finds none is accepted by
# the cluster and quietly does nothing: with "deny everything else" that shuts an app off.
#   ruby .github/ci/k8s-selectors.rb rendered.yaml [more.yaml read as one set]
require "yaml"
docs = ARGV.flat_map { |f| YAML.load_stream(File.read(f)) }.compact
pods = docs.map { |d| d.dig("spec", "template", "metadata", "labels") }.compact
hit = lambda do |s|
  labels = s.key?("matchLabels") || s.key?("matchExpressions") || s.empty? ? s : { "matchLabels" => s }
  pods.any? do |p|
    (labels["matchLabels"] || {}).all? { |k, v| p[k] == v } &&
      (labels["matchExpressions"] || []).all? { |e| e["operator"] == "In" ? e["values"].include?(p[e["key"]]) : abort("teach this check the operator #{e["operator"]}") }
  end
end
lost = docs.flat_map do |d|
  spec = d["spec"] || {}
  selectors = case d["kind"]
              when "Service" then [spec["selector"]]
              when "PodDisruptionBudget" then [spec["selector"]]
              when "NetworkPolicy"
                peers = (spec["ingress"] || []).flat_map { |r| r["from"] || [] } + (spec["egress"] || []).flat_map { |r| r["to"] || [] }
                [spec["podSelector"]] + peers.reject { |p| p["namespaceSelector"] }.map { |p| p["podSelector"] }
              else []
              end
  selectors.compact.reject { |s| hit[s] }.map { |s| "#{d["kind"]} #{d["metadata"]["name"]}: no pod has #{s}" }
end
abort(lost.join("\n")) unless lost.empty?
puts "every selector finds a pod (#{pods.size} kinds of pods)"
