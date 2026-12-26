Pod::Spec.new do |s|
  s.name             = 'DecisionActions'
  s.version          = '1.0.0'
  s.summary          = 'Answer Ngertiin decisions from iOS notifications.'
  s.author           = 'Ngertiin'
  s.homepage         = 'https://ngerti.in'
  s.license          = { :type => 'Apache-2.0' }
  s.source           = { :git => '' }
  s.platform         = :ios, '17.0'
  s.swift_version    = '5.9'
  s.static_framework = true
  s.source_files     = '*.swift'
  s.resource_bundles = { 'DecisionActions_privacy' => ['PrivacyInfo.xcprivacy'] }
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'
end
