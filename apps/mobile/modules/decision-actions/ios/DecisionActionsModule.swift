import ExpoModulesCore

public final class DecisionActionsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DecisionActions")

    Function("setOrigins") { (origins: [[String: String]]) in
      DecisionOrigin.replace(with: origins)
    }
  }
}
