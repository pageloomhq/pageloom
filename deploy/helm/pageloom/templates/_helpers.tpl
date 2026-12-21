{{- define "pageloom.name" -}}{{ .Release.Name }}{{- end -}}

{{- define "pageloom.labels" -}}
app.kubernetes.io/name: pageloom
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "pageloom.selector" -}}
app.kubernetes.io/name: pageloom
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{/* Settings the api and the worker share. */}}
{{- define "pageloom.appEnv" -}}
- name: NODE_ENV
  value: {{ .Values.nodeEnv | quote }}
- name: DEPLOYMENT_MODE
  value: self-hosted
- name: RUN_JOBS
  value: "false"
- name: BETTER_AUTH_URL
  value: {{ .Values.publicUrl | quote }}
- name: STUDIO_URL
  value: {{ .Values.publicUrl | quote }}
# Proxies that append the client's address (adr/0198): the studio server, plus the ingress when on.
- name: TRUST_PROXY
  {{- if kindIs "invalid" .Values.trustProxy }}
  value: {{ ternary "2" "1" .Values.ingress.enabled | quote }}
  {{- else }}
  value: {{ .Values.trustProxy | int | toString | quote }}
  {{- end }}
{{- range $name := list "DATABASE_URL" "REDIS_URL" "BETTER_AUTH_SECRET" "ENCRYPTION_KEY" "STORAGE_SECRET" }}
- name: {{ $name }}
  valueFrom:
    secretKeyRef: { name: {{ $.Values.existingSecret }}, key: {{ $name }} }
{{- end }}
- name: LICENCE
  valueFrom:
    secretKeyRef: { name: {{ .Values.existingSecret }}, key: LICENCE, optional: true }
{{- if .Values.storage.s3.bucket }}
- name: S3_BUCKET
  value: {{ .Values.storage.s3.bucket | quote }}
- name: S3_REGION
  value: {{ .Values.storage.s3.region | quote }}
{{- with .Values.storage.s3.endpoint }}
- name: S3_ENDPOINT
  value: {{ . | quote }}
{{- end }}
{{- range $name := list "AWS_ACCESS_KEY_ID" "AWS_SECRET_ACCESS_KEY" }}
- name: {{ $name }}
  valueFrom:
    secretKeyRef: { name: {{ $.Values.existingSecret }}, key: {{ $name }}, optional: true }
{{- end }}
{{- else }}
- name: STORAGE_DIR
  value: /data/files
{{- end }}
{{- with .Values.extraEnv }}
{{ toYaml . }}
{{- end }}
{{- end -}}

{{- define "pageloom.filesVolume" -}}
{{- if not .Values.storage.s3.bucket }}
volumes:
  - name: files
    persistentVolumeClaim: { claimName: {{ include "pageloom.name" . }}-files }
{{- end }}
{{- end -}}

{{- define "pageloom.filesMount" -}}
{{- if not .Values.storage.s3.bucket }}
volumeMounts:
  - { name: files, mountPath: /data/files }
{{- end }}
{{- end -}}

{{- define "pageloom.podSecurity" -}}
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  runAsGroup: 1000
  fsGroup: 1000
{{- with .Values.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "pageloom.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  capabilities: { drop: ["ALL"] }
{{- end -}}
